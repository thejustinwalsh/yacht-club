# SimDeck xcode27 viewer patch

`embedded-webrtc-capability.patch` contains the bounded client change applied
to the pinned NativeScript/SimDeck PR87 build (`f996ec7c2773387841cabba4bf09fbe10df0081a`).

The desktop viewer report concerns mouse input targeting iOS simulator devices,
so a browser touch-arbitration hypothesis is not sufficient evidence for the
native fix and is not included in the fork. Native phone/iPad acceptance still
requires live viewer proof against both target simulators.

The current embedded Chrome viewer exposes `RTCPeerConnection` but construction
throws `RTCPeerConnection is not a constructor`. The patch probes construction
before negotiation and reports video as unavailable while retaining the
existing serialized `/api/simulators/{udid}/control` WebSocket control path.

The selected-device verification used the iPhone 17 Pro iOS 26.2 simulator
with UDID `B8CAF4AB-814D-4141-9C8E-89D2CE7BE496`. Toolbar App Switcher input
reached the native accessibility state after the fallback socket opened.
Touch drag transport was exercised, but SimDeck-driven native drag results
remain unverified. Mobile MCP swipes independently changed Home Screen pages
2 → 1 → 2; this proves native gestures, not the SimDeck input path. Missing
viewer video does not prevent future verification using native before/after
screenshots or accessibility state.

No pairing codes, access tokens, private data, or simulator reset operations
are recorded here.

The service was subsequently found stopped. It was restored through Portless
and its daemon route retained at `https://yacht-simdeck.localhost:1355/`.
Redacted service status confirmed running and healthy. The next embedded-browser
inspection timed out in `Emulation.setFocusEmulationEnabled`, so no additional
viewer interaction success is claimed. Remove only the stale SimDeck alias
before relaunching; do not use Portless `--force` against a PID-0 static alias.

Later independent verification restored the service after another authoritative
stopped status, retained the same HTTPS alias, and reached a first live WebRTC
video frame in the viewer. On iPhone UDID
`B8CAF4AB-814D-4141-9C8E-89D2CE7BE496`, two actual CUA browser drag gestures
over the measured device canvas left native AX at Home Screen Page 2 of 2.
This is reproduction evidence for the viewer input defect, not a successful
drag. A later lower-level pointer probe hung and was aborted; no fix resulted.
WebRTC availability varies with the browser context and should be probed live,
not treated as universally unavailable.

Service-status checks must run with unrestricted local process and loopback
network visibility. A sandboxed `service status` can report
`processRunning:false`/`healthy:false` while the daemon and listener are still
alive; do not restart, replace aliases, or infer a stopped service from that
result alone. Confirm the same status with the permitted host-level check and
an explicit loopback probe before changing service state.
