/* The download button: build details from the public GitHub API, read in the
   browser. While the repo is private the API answers 404: the button then
   says so instead of pointing at a file nobody can fetch. Offline or rate
   limited: the button keeps pointing at the newest build. */
(function () {
  'use strict';
  var API = 'https://api.github.com/repos/JorikSchellekens/hatch/releases/tags/latest';
  var APK = 'https://github.com/JorikSchellekens/hatch/releases/download/latest/hatch.apk';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var dl = document.getElementById('dl');
  var label = document.getElementById('dlText');
  var build = document.getElementById('build');
  if (!dl) return;
  function closed() {
    dl.removeAttribute('href');
    dl.setAttribute('aria-disabled', 'true');
    if (label) label.textContent = 'Invite only, for now';
    if (build) build.textContent = 'Hatch is early. Downloads open here when it goes public.';
    var qr = document.querySelector('.qr'); if (qr) qr.style.display = 'none';
    window.hatchRelease = { closed: true };
  }
  fetch(API, { headers: { Accept: 'application/vnd.github+json' } }).then(function (r) {
    if (r.status === 404) { closed(); return null; }
    if (!r.ok) throw new Error('http ' + r.status);
    return r.json();
  }).then(function (rel) {
    if (!rel) return;
    var apk = (rel.assets || []).filter(function (a) { return a.name === 'hatch.apk'; })[0];
    if (!apk) throw new Error('no apk');
    dl.href = apk.browser_download_url;
    var m = /^Build (\d+)/.exec(rel.body || ''), d = new Date(apk.updated_at);
    var line = (m ? 'Build ' + m[1] + ', ' : 'Built ') + d.getDate() + ' ' + MONTHS[d.getMonth()] + ', ' + Math.round(apk.size / 1e6) + ' MB. ';
    if (build) build.innerHTML = line + '<a href="/download/">Checksum and changes</a>';
    window.hatchRelease = { release: rel, apk: apk };
    document.dispatchEvent(new CustomEvent('hatch-release', { detail: window.hatchRelease }));
  }).catch(function () {
    dl.href = APK;
    if (build) build.innerHTML = 'Always the newest build. <a href="/download/">Checksum and changes</a>';
  });
})();
