# Host UI Design System Extraction Checklist

Complete this checklist by reading the host frontend repository before writing any AI workbench component.

## 1. Framework & Component Library
- [ ] Frontend framework & version (`React`, `Vue 3`, `Angular`, `Svelte`, etc.)
- [ ] Primary UI library (`Ant Design`, `Element Plus`, `shadcn/ui`, `Arco Design`, `Naive UI`, `MUI`, custom)
- [ ] Icon library (`lucide-react`, `@ant-design/icons`, `@element-plus/icons-vue`, Heroicons, custom SVG)
- [ ] Styling approach (`Tailwind CSS`, `CSS Modules`, `SCSS/Less variables`, `styled-components`, `UnoCSS`)

## 2. Theme Tokens & Visual Language
Record exact variable/token names from the host codebase:
- [ ] **Page & panel backgrounds**: e.g., `--bg-page`, `--bg-container`, `--bg-elevated`
- [ ] **Text hierarchy**: primary, secondary, muted/placeholder, disabled
- [ ] **Brand / primary action color**: default, hover, active, subtle background
- [ ] **Semantic status tokens**: success (completed tool), warning (`L2` confirmation), danger (`L3` / error / denied), info (running)
- [ ] **Borders & dividers**: default border color, focus ring token
- [ ] **Geometry**: border radius (`card`, `button`, `input`, `badge`), density/spacing scale, shadow levels
- [ ] **Typography**: font family, body size (`13px`/`14px`), mono font for IDs/order numbers

## 3. Host Application Conventions
- [ ] **Theme switching**: CSS class (`.dark`), `data-theme`, or provider token reactivity
- [ ] **Internationalization (i18n)**: locale files & helper (`t(...)` / `$t(...)`)
- [ ] **HTTP / Auth client**: shared Axios/Fetch wrapper that injects current user JWT/cookie/tenant headers and `traceId`
- [ ] **Routing & deep links**: how to navigate from a tool result card (e.g., an order number) to the existing native detail page
- [ ] **Permissions in UI**: how the host hides/disables features based on current user permissions
