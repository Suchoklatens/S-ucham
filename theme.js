// słuch'am: light or dark theme. Loaded in <head>, before the page is drawn, so the chosen theme does not flash.
// The choice is a setting of this device ("slucham_theme": light | dark; no entry = follow the system) and is not in the backup.
(function(){
  'use strict';
  var COL = {light:'#f7f4ee', dark:'#141415'};          // --bg of each theme, also the colour of the bar at the top
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function pick(){ try { var t = localStorage.getItem('slucham_theme'); return t === 'light' || t === 'dark' ? t : 'auto'; } catch (e){ return 'auto'; } }
  function effective(t){ return t === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : t; }
  function apply(t){
    var root = document.documentElement;
    if (t === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++){
      var m = metas[i];
      if (!m.hasAttribute('data-media')) m.setAttribute('data-media', m.getAttribute('media') || '');
      var media = m.getAttribute('data-media');
      if (t === 'auto'){ if (media) m.setAttribute('media', media); m.setAttribute('content', /dark/.test(media) ? COL.dark : COL.light); }
      else { m.removeAttribute('media'); m.setAttribute('content', COL[t]); }
    }
  }
  function changed(){ try { window.dispatchEvent(new Event('themechange')); } catch (e){} }
  window.THEME = {
    get: pick,
    effective: function(){ return effective(pick()); },
    set: function(t){
      try { if (t === 'light' || t === 'dark') localStorage.setItem('slucham_theme', t); else localStorage.removeItem('slucham_theme'); } catch (e){}
      apply(pick()); changed();
    }
  };
  apply(pick());
  // the theme-color tags come before this script in <head>; once the page is parsed, set them as well
  document.addEventListener('DOMContentLoaded', function(){ apply(pick()); });
  if (mq){ var on = function(){ if (pick() === 'auto') changed(); }; if (mq.addEventListener) mq.addEventListener('change', on); else if (mq.addListener) mq.addListener(on); }
})();
