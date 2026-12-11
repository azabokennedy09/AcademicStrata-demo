// Keeps the main menu bar visible while scrolling. The thin contact strip above it scrolls away.
(function () {
  "use strict";
  var h = document.querySelector("header:not(.ad-bar)");
  if (!h) return;
  var top = h.querySelector(".topbar"), main = h.querySelector(".mainbar"), root = document.documentElement, tbh = 0;

  function measure() {
    tbh = top ? top.offsetHeight : 0;
    root.style.setProperty("--tbh", tbh + "px");
    root.style.setProperty("--hh", (main ? main.offsetHeight : h.offsetHeight) + "px");
    onScroll();
  }
  function onScroll() { h.classList.toggle("stuck", window.scrollY > tbh + 2); }

  measure();
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", measure);
  window.addEventListener("orientationchange", measure);
  if (window.ResizeObserver) {
    var ro = new ResizeObserver(measure);
    ro.observe(h); if (top) ro.observe(top); if (main) ro.observe(main);
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
})();
