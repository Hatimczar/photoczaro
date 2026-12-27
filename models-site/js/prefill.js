/* Invitation links: apply#prefill=<base64url JSON> fills text fields for the
   applicant to check. The data stays in the browser (a #fragment is never sent
   to the server) and is removed from the address bar at once, so this script
   must load before consent.js. Photos and consent boxes are never filled. */
(function () {
  "use strict";
  var m = /^#prefill=([A-Za-z0-9_-]+)$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, "", location.pathname + location.search);
  try {
    var bytes = Uint8Array.from(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")), function (c) { return c.charCodeAt(0); });
    window.PhotoczaroPrefill = JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) { /* a damaged link leaves the form empty */ }
})();
