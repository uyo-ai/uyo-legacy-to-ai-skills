package aiadapter

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"time"
)

type RiskTier string

const (
	RiskL0 RiskTier = "L0"
	RiskL1 RiskTier = "L1"
	RiskL2 RiskTier = "L2"
	RiskL3 RiskTier = "L3"
)

type CallerContext struct {
	UserID         string
	TenantID       string
	DepartmentID   string
	Permissions    map[string]struct{}
	OBOToken       string
	TraceID        string
	ConversationID string
}

type ConfirmationRequest struct {
	ConfirmationToken string         `json:"confirmationToken"`
	ExpiresAt         string         `json:"expiresAt"`
	Title             string         `json:"title"`
	Summary           map[string]any `json:"summary"`
}

type ToolError struct {
	Code                string               `json:"code"`
	Message             string               `json:"message"`
	Retryable           bool                 `json:"retryable"`
	SuggestedAction     string               `json:"suggestedAction,omitempty"`
	ConfirmationRequest *ConfirmationRequest `json:"confirmationRequest,omitempty"`
}

type ToolResult struct {
	OK        bool       `json:"ok"`
	Data      any        `json:"data,omitempty"`
	Truncated bool       `json:"truncated,omitempty"`
	Error     *ToolError `json:"error,omitempty"`
}

type ConfirmationStore interface {
	Issue(ctx context.Context, userID, toolName, argsHash string, ttl time.Duration) (token string, expiresAt string, err error)
	Consume(ctx context.Context, token, userID, toolName, argsHash string) (bool, error)
}

type AuditLogger interface {
	Record(ctx context.Context, entry map[string]any)
}

type ToolSpec struct {
	ToolName            string
	RiskTier            RiskTier
	RequiredPermissions []string
	ConfirmationTitle   string
	ExecuteLegacy       func(ctx context.Context, args map[string]any, caller *CallerContext) (any, error)
}

type LegacyAPIAdapter struct {
	confirmStore ConfirmationStore
	auditLogger  AuditLogger
}

func NewLegacyAPIAdapter(confirmStore ConfirmationStore, auditLogger AuditLogger) *LegacyAPIAdapter {
	return &LegacyAPIAdapter{confirmStore: confirmStore, auditLogger: auditLogger}
}

func canonicalArgsHash(rawArgs map[string]any) string {
	filtered := make(map[string]any, len(rawArgs))
	for k, v := range rawArgs {
		if k == "confirmationToken" {
			continue
		}
		filtered[k] = v
	}
	b, _ := json.Marshal(filtered)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func (a *LegacyAPIAdapter) Invoke(ctx context.Context, spec ToolSpec, rawArgs map[string]any, caller *CallerContext) ToolResult {
	started := time.Now()
	argsHash := canonicalArgsHash(rawArgs)
	status := "error"

	defer func() {
		if caller != nil && caller.UserID != "" && a.auditLogger != nil {
			a.auditLogger.Record(ctx, map[string]any{
				"traceId":        caller.TraceID,
				"conversationId": caller.ConversationID,
				"userId":         caller.UserID,
				"tenantId":       caller.TenantID,
				"toolName":       spec.ToolName,
				"riskTier":       string(spec.RiskTier),
				"status":         status,
				"latencyMs":      time.Since(started).Milliseconds(),
				"argsHash":       argsHash,
			})
		}
	}()

	if caller == nil || caller.UserID == "" || caller.OBOToken == "" {
		status = "denied"
		return ToolResult{OK: false, Error: &ToolError{
			Code: "PERMISSION_DENIED", Message: "Authenticated OBO user context is required.", Retryable: false,
		}}
	}

	for _, perm := range spec.RequiredPermissions {
		if _, ok := caller.Permissions[perm]; !ok {
			status = "denied"
			return ToolResult{OK: false, Error: &ToolError{
				Code: "PERMISSION_DENIED", Message: fmt.Sprintf("Missing required permission: %s", perm), Retryable: false,
			}}
		}
	}

	if spec.RiskTier == RiskL2 || spec.RiskTier == RiskL3 {
		token, _ := rawArgs["confirmationToken"].(string)
		if token == "" {
			issued, expiresAt, err := a.confirmStore.Issue(ctx, caller.UserID, spec.ToolName, argsHash, 5*time.Minute)
			if err != nil {
				return ToolResult{OK: false, Error: &ToolError{Code: "UPSTREAM_ERROR", Message: err.Error(), Retryable: true}}
			}
			summary := make(map[string]any, len(rawArgs))
			for k, v := range rawArgs {
				if k != "confirmationToken" {
					summary[k] = v
				}
			}
			title := spec.ConfirmationTitle
			if title == "" {
				title = fmt.Sprintf("Confirm %s", spec.ToolName)
			}
			status = "confirmation_required"
			return ToolResult{OK: false, Error: &ToolError{
				Code:            "CONFIRMATION_REQUIRED",
				Message:         "Explicit user confirmation is required before executing this mutation.",
				Retryable:       false,
				SuggestedAction: "Display the confirmation card and re-invoke with confirmationToken after approval.",
				ConfirmationRequest: &ConfirmationRequest{
					ConfirmationToken: issued,
					ExpiresAt:         expiresAt,
					Title:             title,
					Summary:           summary,
				},
			}}
		}

		consumed, err := a.confirmStore.Consume(ctx, token, caller.UserID, spec.ToolName, argsHash)
		if err != nil || !consumed {
			status = "denied"
			return ToolResult{OK: false, Error: &ToolError{
				Code: "PERMISSION_DENIED", Message: "Confirmation token is invalid, expired, or does not match arguments.", Retryable: false,
			}}
		}
	}

	businessArgs := make(map[string]any, len(rawArgs))
	for k, v := range rawArgs {
		if k != "confirmationToken" {
			businessArgs[k] = v
		}
	}

	data, err := spec.ExecuteLegacy(ctx, businessArgs, caller)
	if err != nil {
		status = "error"
		// Log raw err server-side with caller.TraceID; never leak internal SQL/stack details to the LLM.
		return ToolResult{OK: false, Error: &ToolError{
			Code: "UPSTREAM_ERROR", Message: "Upstream business service failed. Check server audit logs using traceId.", Retryable: true,
		}}
	}

	status = "ok"
	return ToolResult{OK: true, Data: data}
}
