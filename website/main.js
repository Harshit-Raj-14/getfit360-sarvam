// GetFit 360 landing page
(() => {
  // Every "Get the app" button points here.
  const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.getfit360.app";
  const SCENE_MS = 7000;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  document.querySelectorAll("[data-play]").forEach((a) => {
    a.href = PLAY_STORE_URL;
    a.target = "_blank";
    a.rel = "noopener";
  });
  document.getElementById("year").textContent = new Date().getFullYear();

  /* ---------- nav shadow on scroll ---------- */
  const nav = document.getElementById("nav");
  const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 20);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------- number counters ---------- */
  const fmt = (n, decimals) =>
    decimals ? n.toFixed(decimals) : Math.round(n).toLocaleString("en-IN");

  function countUp(el) {
    const target = parseFloat(el.dataset.count);
    const decimals = parseInt(el.dataset.decimals || "0", 10);
    const suffix = el.dataset.suffix || "";
    const delay = parseInt(el.dataset.delay || "0", 10);
    const duration = parseInt(el.dataset.duration || "1800", 10);
    clearTimeout(el._t);
    cancelAnimationFrame(el._raf);
    el.textContent = fmt(0, decimals) + suffix;
    if (reduceMotion) { el.textContent = fmt(target, decimals) + suffix; return; }
    el._t = setTimeout(() => {
      const start = performance.now();
      const tick = (now) => {
        const p = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = fmt(target * eased, decimals) + suffix;
        if (p < 1) el._raf = requestAnimationFrame(tick);
      };
      el._raf = requestAnimationFrame(tick);
    }, delay);
  }

  /* ---------- reveal on scroll ---------- */
  const revealTargets = document.querySelectorAll(".reveal, [data-inview]");
  // Stagger siblings that reveal together.
  document.querySelectorAll(".bento, .steps, .faq-list, .hero-copy").forEach((group) => {
    [...group.querySelectorAll(":scope > .reveal")].forEach((el, i) => el.style.setProperty("--d", `${(i % 4) * 0.08}s`));
  });

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("in-view");
        entry.target.querySelectorAll("[data-count]").forEach((el) => {
          if (!el.closest(".scene")) countUp(el);
        });
        io.unobserve(entry.target);
      });
    },
    { threshold: 0.15, rootMargin: "0px 0px -40px 0px" }
  );
  revealTargets.forEach((el) => io.observe(el));

  /* ---------- demo player ---------- */
  const tabsWrap = document.querySelector(".demo-tabs");
  const tabs = [...document.querySelectorAll(".demo-tab")];
  const scenes = [...document.querySelectorAll(".scene")];
  const stage = document.querySelector(".demo-stage");
  tabsWrap.style.setProperty("--scene-ms", `${SCENE_MS}ms`);

  // A scene with data-video plays a real screen recording instead of its animation.
  scenes.forEach((scene) => {
    const src = scene.dataset.video;
    if (!src) return;
    const video = document.createElement("video");
    Object.assign(video, { src, muted: true, playsInline: true, preload: "metadata" });
    video.setAttribute("muted", "");
    video.setAttribute("playsinline", "");
    video.addEventListener("error", () => video.remove()); // fall back to the animation
    scene.appendChild(video);
  });

  let current = 0;
  let elapsed = 0;
  let last = 0;
  let paused = false;
  let visible = false;

  function play(index) {
    current = index;
    elapsed = 0;
    tabs.forEach((t, i) => {
      const on = i === index;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-selected", on);
      // Restart the progress bar.
      const bar = t.querySelector(".tab-progress");
      bar.style.animation = "none";
      void bar.offsetWidth;
      bar.style.animation = "";
    });
    scenes.forEach((s, i) => {
      s.classList.remove("is-playing");
      const video = s.querySelector("video");
      if (video) video.pause();
      if (i !== index) return;
      void s.offsetWidth; // restart CSS animations
      s.classList.add("is-playing");
      s.querySelectorAll("[data-count]").forEach(countUp);
      if (video) { video.currentTime = 0; video.play().catch(() => {}); }
    });
  }

  function setPaused(p) {
    paused = p;
    tabsWrap.classList.toggle("paused", p || !visible);
    stage.classList.toggle("paused", p);
  }

  function loop(now) {
    const dt = last ? now - last : 0;
    last = now;
    if (!paused && visible && !reduceMotion) {
      const video = scenes[current].querySelector("video");
      const length = video && video.duration ? video.duration * 1000 : SCENE_MS;
      elapsed += dt;
      if (elapsed >= length) play((current + 1) % scenes.length);
    }
    requestAnimationFrame(loop);
  }

  tabs.forEach((tab, i) => tab.addEventListener("click", () => play(i)));
  stage.addEventListener("mouseenter", () => setPaused(true));
  stage.addEventListener("mouseleave", () => setPaused(false));

  new IntersectionObserver(([entry]) => {
    const wasVisible = visible;
    visible = entry.isIntersecting;
    tabsWrap.classList.toggle("paused", paused || !visible);
    if (visible && !wasVisible) play(current);
  }, { threshold: 0.35 }).observe(document.getElementById("demo"));

  requestAnimationFrame(loop);

  /* ---------- pointer effects (desktop only) ---------- */
  if (reduceMotion || !window.matchMedia("(pointer: fine)").matches) return;

  const glow = document.querySelector(".cursor-glow");
  document.body.classList.add("has-pointer");
  window.addEventListener("pointermove", (e) => {
    glow.style.transform = `translate(${e.clientX - 260}px, ${e.clientY - 260}px)`;
  }, { passive: true });

  document.querySelectorAll("[data-tilt]").forEach((el) => {
    const strength = el.classList.contains("phone") ? 10 : 5;
    el.addEventListener("pointermove", (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty("--mx", `${x * 100}%`);
      el.style.setProperty("--my", `${y * 100}%`);
      el.style.transform = `perspective(900px) rotateY(${(x - 0.5) * strength}deg) rotateX(${(0.5 - y) * strength}deg) translateY(-4px)`;
    });
    el.addEventListener("pointerleave", () => { el.style.transform = ""; });
  });
})();
