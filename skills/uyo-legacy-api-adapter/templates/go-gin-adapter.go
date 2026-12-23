package aiadapter

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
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
	ConfirmationToken    string         `json:"confirmationToken"`
	ExpiresAt            string         `json:"expiresAt"`
	Title                string         `json:"title"`
	Summary              map[string]any `json:"summary"`
	DualApprovalRequired bool           `json:"dualApprovalRequired,omitempty"`
	EditableFields       []string       `json:"editableFields,omitempty"`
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
	Issue(ctx context.Context, userID, toolName, argsHash string, ttl time.Duration, dualApprovalRequired bool) (token string, expiresAt string, err error)
	Consume(ctx context.Context, token, userID, toolName, argsHash string) (bool, error)
	// ConsumeDualApproval atomically validates a server-side L3 approval record where approverID != requesterID.
	ConsumeDualApproval(ctx context.Context, token, requesterID, toolName, argsHash string) (bool, error)
}

type AuditLogger interface {
	Record(ctx context.Context, entry map[string]any)
}

type ToolSpec struct {
	ToolName            string
	RiskTier            RiskTier
	RequiredPermissions []string
	SummaryFields       []string
	EditableFields      []string
	PIIFields           []string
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

func stripControlArgs(rawArgs map[string]any) map[string]any {
	filtered := make(map[string]any, len(rawArgs))
	for k, v := range rawArgs {
		if k == "confirmationToken" || k == "approvalRequestId" {
			continue
		}
		filtered[k] = v
	}
	return filtered
}

func excludeKeys(args map[string]any, excluded map[string]struct{}) map[string]any {
	out := make(map[string]any, len(args))
	for k, v := range args {
		if _, skip := excluded[k]; !skip {
			out[k] = v
		}
	}
	return out
}

func canonicalArgsHash(businessArgs map[string]any) (string, error) {
	// Disable HTML escaping (<>&) so canonical JSON matches TS/Java/Python/C#/PHP SHA-256 byte-for-byte.
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(businessArgs); err != nil {
		return "", err
	}
	canonical := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
	sum := sha256.Sum256(canonical)
	return hex.EncodeToString(sum[:]), nil
}

func maskPII(raw string) string {
	r := []rune(raw)
	if len(r) <= 4 {
		return "****"
	}
	return string(r[:2]) + "****" + string(r[len(r)-2:])
}

func redactPII(value any, piiSet map[string]struct{}) any {
	if len(piiSet) == 0 || value == nil {
		return value
	}
	switch v := value.(type) {
	case map[string]any:
		out := make(map[string]any, len(v))
		for k, item := range v {
			if _, isPII := piiSet[k]; isPII {
				if s, ok := item.(string); ok {
					out[k] = maskPII(s)
					continue
				}
			}
			out[k] = redactPII(item, piiSet)
		}
		return out
	case []any:
		out := make([]any, len(v))
		for i, item := range v {
			out[i] = redactPII(item, piiSet)
		}
		return out
	default:
		return value
	}
}

// Fail-closed summary projection: never echoes raw businessArgs when summaryFields is empty.
func buildSafeSummary(businessArgs map[string]any, summaryFields []string, piiSet map[string]struct{}) map[string]any {
	projected := make(map[string]any)
	for _, field := range summaryFields {
		if val, exists := businessArgs[field]; exists {
			projected[field] = val
		}
	}
	redacted, _ := redactPII(projected, piiSet).(map[string]any)
	return redacted
}

func (a *LegacyAPIAdapter) Invoke(ctx context.Context, spec ToolSpec, rawArgs map[string]any, caller *CallerContext) ToolResult {
	started := time.Now()
	businessArgs := stripControlArgs(rawArgs)
	argsHash, hashErr := canonicalArgsHash(businessArgs)
	editableSet := make(map[string]struct{})
	var editableList []string
	if spec.RiskTier == RiskL2 && len(spec.EditableFields) > 0 {
		for _, f := range spec.EditableFields {
			editableSet[f] = struct{}{}
			editableList = append(editableList, f)
		}
	}
	lockedArgsHash := argsHash
	if hashErr == nil && len(editableSet) > 0 {
		lockedArgsHash, hashErr = canonicalArgsHash(excludeKeys(businessArgs, editableSet))
	}
	isMutation := spec.RiskTier == RiskL2 || spec.RiskTier == RiskL3
	confirmationTokenID := ""
	idempotencyKey := ""
	status := "error"

	defer func() {
		if caller != nil && caller.UserID != "" && a.auditLogger != nil {
			a.auditLogger.Record(ctx, map[string]any{
				"traceId":             caller.TraceID,
				"conversationId":      caller.ConversationID,
				"userId":              caller.UserID,
				"tenantId":            caller.TenantID,
				"toolName":            spec.ToolName,
				"riskTier":            string(spec.RiskTier),
				"status":              status,
				"latencyMs":           time.Since(started).Milliseconds(),
				"argsHash":            argsHash,
				"lockedArgsHash":      lockedArgsHash,
				"confirmationTokenId": confirmationTokenID,
				"idempotencyKey":      idempotencyKey,
			})
		}
	}()

	if hashErr != nil {
		return ToolResult{OK: false, Error: &ToolError{
			Code: "VALIDATION_ERROR", Message: "Tool arguments are not JSON-serializable.", Retryable: false,
		}}
	}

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

	piiSet := make(map[string]struct{}, len(spec.PIIFields))
	for _, f := range spec.PIIFields {
		piiSet[f] = struct{}{}
	}

	// TODO(guard): Stage 2 anti-IDOR ownership check + Stage 3 input schema validation (pageSize <= 50).

	if isMutation {
		if rawIdk, ok := rawArgs["idempotencyKey"].(string); ok && strings.TrimSpace(rawIdk) != "" {
			idempotencyKey = strings.TrimSpace(rawIdk)
		} else {
			idkSum := sha256.Sum256([]byte(caller.UserID + ":" + spec.ToolName + ":" + argsHash))
			idempotencyKey = "idk_" + hex.EncodeToString(idkSum[:])[:24]
		}
		businessArgs["idempotencyKey"] = idempotencyKey

		dualRequired := spec.RiskTier == RiskL3
		token, _ := rawArgs["confirmationToken"].(string)
		if token == "" {
			issued, expiresAt, err := a.confirmStore.Issue(ctx, caller.UserID, spec.ToolName, lockedArgsHash, 5*time.Minute, dualRequired)
			if err != nil {
				// Log raw err server-side with caller.TraceID; never leak internal store/DB details.
				return ToolResult{OK: false, Error: &ToolError{
					Code: "UPSTREAM_ERROR", Message: "Failed to initialize confirmation state. Check server audit logs.", Retryable: false,
				}}
			}
			if len(issued) > 12 {
				confirmationTokenID = issued[:12]
			} else {
				confirmationTokenID = issued
			}
			summary := buildSafeSummary(businessArgs, spec.SummaryFields, piiSet)
			title := spec.ConfirmationTitle
			if title == "" {
				title = fmt.Sprintf("Confirm %s", spec.ToolName)
			}
			status = "confirmation_required"
			msg := "Explicit user confirmation is required before executing this mutation."
			hint := "Display the confirmation card and re-invoke with confirmationToken after approval."
			if dualRequired {
				msg = "Dual approval by a different authorized reviewer is required before executing this high-risk action."
				hint = "Route this confirmationToken for independent second-party approval (approverID != requesterID) before retrying."
			}
			return ToolResult{OK: false, Error: &ToolError{
				Code:            "CONFIRMATION_REQUIRED",
				Message:         msg,
				Retryable:       false,
				SuggestedAction: hint,
				ConfirmationRequest: &ConfirmationRequest{
					ConfirmationToken:    issued,
					ExpiresAt:            expiresAt,
					Title:                title,
					Summary:              summary,
					DualApprovalRequired: dualRequired,
					EditableFields:       editableList,
				},
			}}
		}

		if len(token) > 12 {
			confirmationTokenID = token[:12]
		} else {
			confirmationTokenID = token
		}
		var (
			consumed bool
			err      error
		)
		if dualRequired {
			consumed, err = a.confirmStore.ConsumeDualApproval(ctx, token, caller.UserID, spec.ToolName, lockedArgsHash)
		} else {
			consumed, err = a.confirmStore.Consume(ctx, token, caller.UserID, spec.ToolName, lockedArgsHash)
		}
		if err != nil || !consumed {
			status = "denied"
			msg := "Confirmation token is invalid, expired, or does not match arguments."
			if dualRequired {
				msg = "Dual-approval token is invalid, expired, self-approved, or does not match arguments."
			}
			return ToolResult{OK: false, Error: &ToolError{
				Code: "PERMISSION_DENIED", Message: msg, Retryable: false,
			}}
		}
	}

	data, err := spec.ExecuteLegacy(ctx, businessArgs, caller)
	if err != nil {
		status = "error"
		// Log raw err server-side with caller.TraceID; never leak internal SQL/stack details to the LLM.
		// Never auto-retry L2/L3 mutations on timeout/error to prevent duplicate orders or double charges.
		suggested := ""
		if isMutation {
			suggested = "Do NOT auto-retry this write operation. Query latest record status or reconcile with idempotencyKey first."
		}
		return ToolResult{OK: false, Error: &ToolError{
			Code: "UPSTREAM_ERROR", Message: "Upstream business service failed. Check server audit logs using traceId.", Retryable: !isMutation, SuggestedAction: suggested,
		}}
	}

	safeData := redactPII(data, piiSet)
	status = "ok"
	return ToolResult{OK: true, Data: safeData}
}
