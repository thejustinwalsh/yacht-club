# Approved agents reference

Generated with the built-in image tool on September 30, 2026. Source:
`24-approved-agents.png` (1536 × 1024), dark desktop panel and light phone panel.
This is an implementation reference in the accepted Afterhours direction, not
a newly user-approved visual revision. All identities and rows are synthetic.

## Visual contract

- Desktop reference: left panel approximately x28–1063; 28–36px inset, grouped
  rows ~85px tall, quiet violet borders, permission pills and trailing actions.
- Phone reference: right panel x1095–1511; 20px inset, vertically stacked fields,
  inline revoke confirmation within the affected row. Preserve 44px touch targets.
- Reading order: approved agents, permission/status per row, add action, expanded
  creation form. No generic admin table, slogans, navigation changes, or counters.
- Reuse FieldGroup, ReviewRow, DecisionActions, Button, Status and CalendarDateField.
  Form values/focus belong to React/native controls; no ECS for text entry.
- Adaptation: primary action uses the locked acid token (generator used violet).
  Agent IDs are the actual row labels; there is no invented display-name field.
  Long identity values wrap. Explicit expiry is 00:00 UTC on the chosen date;
  show that consequence by the real calendar control. No expiry remains explicit.
- Theme follows system; use locked font roles. No perpetual glow animation.
- Acceptance: actual settings composition, phone390/tablet820/desktop1440, both
  themes, keyboard, empty/owner/non-owner/loading/error/revoked/confirmation;
  create/reload/revoke persistence is separate from visual inspection.

## Exact generation prompt

Use case: ui-mockup. Create a polished flat interface reference board for Yacht Club approved-agent settings, paired desktop dark and phone light. Existing design: carbon #111014, graphite #1C1A21, bone #F4F1E9, violet #B49AFF, acid #E5EA36 dark text for primary action. Space Grotesk headings, Inter UI, IBM Plex Mono metadata. No nautical imagery, no slogans, no subtitles, no technical report. Title 'Approved agents'. Desktop: calm compact surface with two tidy stacked rows: 'Planning assistant', violet 'Read only', 'Active', small 'Revoke' action; 'Nightly importer', 'Read · Import', 'Active', Revoke. Below, expanded form titled 'Add agent', real-looking labeled fields Agent ID, Identity issuer, Identity subject, permission checkbox group Read records / Import records / Update budget / Update projections, Expires optional date field. Primary 'Approve agent', secondary Cancel. Include small meaningful note 'Agents cannot trade or transfer money.' Phone: same composition one column with an inline revoke confirmation 'Revoke access?' and Cancel / Revoke access buttons. Use generous 24px panel padding, 12px radii, thin subdued borders, restrained violet rim lighting, clean typography and no exaggerated glow. Only synthetic identity placeholders issuer.example.test and household-reader. No financial records, no names of real people, no fake charts. Aim for implementable exact semantic controls and thoughtful mobile reflow. Board should be orthographic screen designs, no device hardware or perspective.

## Token inventory extension

Use the existing per-agent row rather than a new settings surface. `Manage tokens`
expands metadata below the row: token identifier, creation/revocation time, and
an inline revoke confirmation. No raw secrets or hashes appear in inventory.
Reuse Inter UI labels, Mono identifiers, Timestamp, and existing Button styles;
keep 44px touch targets and wrap long IDs at phone widths. Pagination is an
explicit Show more action. Errors retain a retry path. Verify a token remains
individually revocable after its one-time handoff has been dismissed.

## Connected setup composition — September 30

Observed on the real `/setup` route at 820×1180: reminder and offline surfaces
were touching, the agent heading touched the preceding card, and the add action
stretched across the entire content column. Preserve the reference's separated
section rhythm (24px between connected sections) using the existing Stack;
use Cluster for a content-sized Add agent action. Keep the single-column reading
order on phone/tablet without adding another enclosing card or visible subtitle.
Acceptance now includes persisted create/reload/token/revoke in the actual route,
not just the mounted workshop composition. The generated reference covers the
agent region; it does not specify the onboarding fields above it.
