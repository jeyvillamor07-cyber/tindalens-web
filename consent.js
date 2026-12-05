// Cookie / analytics consent. Analytics cookies are set ONLY after "Accept".
import { extras } from './extras.js';
const KEY = 'tl_consent';
const get = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const set = (v) => { try { localStorage.setItem(KEY, v); } catch {} };
async function start() { (await import('./firebase.js')).startAnalytics(); }

if (extras.measurementId) {
  const v = get();
  if (v === 'yes') start();
  else if (v !== 'no') {
    const bar = document.createElement('div');
    bar.className = 'consent';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Cookie notice');
    bar.innerHTML = '<p>TindaLens uses Google Analytics cookies to count visits and improve the system. Store data is never shared. <a href="privacy.html">Privacy policy</a></p>'
      + '<div><button class="btn" type="button" data-c="no">No thanks</button> <button class="btn primary" type="button" data-c="yes">Accept</button></div>';
    bar.addEventListener('click', (e) => {
      const c = e.target.closest('button')?.dataset.c; if (!c) return;
      set(c); bar.remove(); if (c === 'yes') start();
    });
    document.body.appendChild(bar);
  }
}
