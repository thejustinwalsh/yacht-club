# Offline device controls

## Reference and composition

The reference is the `Review reminders` surface in
`docs/engineering/previews/push-setup-unconfigured-820.png`, an 820px setup
surface. `OfflineDeviceControls` uses the same full-width subtle `Surface`,
approximately 16px inset, rounded border, Space Grotesk heading, and Inter
controls. It is intended to sit beside or directly after review reminders in a
settings/setup flow.

The reading order is title, short consequence-focused explanation, state
status, dates when a snapshot exists, then wrapped actions. The recovery state
adds the one-time generated key and a confirmation field before its actions.
Controls retain 44px targets and use the existing `Button`, `Field`, `Status`,
`Text`, and semantic token primitives.

## State and responsive contract

The controlled state is `loading`, `unavailable`, `ready`, `recovery`,
`locked`, `unlocked`, or `expired`. The component owns no persistence,
clipboard, crypto, timers, or network side effects. Recovery input stays with
the caller; the input disables autocomplete, autocorrect, capitalization, and
spellcheck. The key can wrap anywhere on compact widths. Actions wrap in one
column naturally without hiding deletion or lock controls.

The control follows system light/dark tokens, targets readability at 320px and
200% zoom, and preserves keyboard focus semantics. Passkey encryption creates a
separate local credential; it does not sign the user into the server. Recovery
setup remains an explicit alternative when the authenticator lacks PRF support.

## Acceptance remaining

Setup includes the connected controls. The synthetic recovery journey verifies
encryption, unlock, wrong-key rejection, cross-tab lock, reload, and deletion in
the browser. Signed-in enrollment, integrated passkey controls, refreshed visual
captures, and actual iPad/phone PWA acceptance remain open.

## Standalone offline entry

The offline navigation fallback now has its own bundled React entry using these
same controls and semantic tokens. Its reading order is the Yacht Club offline
heading, local-device unlock surface, saved amounts when unlocked, and a reconnect
link. It does not load the authenticated application shell, assistant model, or
server-rendered page payload. The build precaches only the public JS/CSS alongside
the existing public shell/fonts. The strict production shell check verifies that
its JavaScript and CSS are cached and its React controls render with networking
disabled. Metadata distinguishes snapshot save time from the underlying plan
source date; unlocking old data must not imply a fresh account sync.
