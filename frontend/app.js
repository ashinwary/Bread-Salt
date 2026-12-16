// Bread & Salt frontend logic
// Chat widget: sends messages to the backend (/api/chat) and shows the replies.

// Mobile nav: close the CSS-only dropdown after a link is tapped.
(function () {
  const navToggle = document.getElementById("nav-toggle");
  if (!navToggle) return;
  document.querySelectorAll(".site-nav a").forEach((link) =>
    link.addEventListener("click", () => { navToggle.checked = false; })
  );
})();

(function () {
  const CHAT_ENDPOINT = "/api/chat";
  const HISTORY_LIMIT = 10; // recent turns sent along with each new message
  const REQUEST_TIMEOUT_MS = 60000;
  const ERROR_REPLY = "Sorry, I couldn’t reach our chat assistant just now. Please check your connection and try again.";

  // Successful exchanges only, as { role: "user" | "assistant", content }.
  const history = [];

  const chat = document.getElementById("chat");
  const toggle = document.getElementById("chat-toggle");
  const closeBtn = document.getElementById("chat-close");
  const win = document.getElementById("chat-window");
  const messages = document.getElementById("chat-messages");
  const form = document.getElementById("chat-form");
  const input = document.getElementById("chat-input");
  if (!chat || !win || !form) return;

  function openChat() {
    win.hidden = false;
    requestAnimationFrame(() => chat.classList.add("is-open")); // let the slide-up transition run
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-label", "Close chat");
    input.focus();
  }

  function closeChat() {
    chat.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Open chat");
    setTimeout(() => { if (!chat.classList.contains("is-open")) win.hidden = true; }, 250);
    toggle.focus();
  }

  // textContent (not innerHTML) so user text is never parsed as HTML.
  function addBubble(text, who) {
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble " + who;
    bubble.textContent = text;
    messages.appendChild(bubble);
    messages.scrollTop = messages.scrollHeight;
    return bubble;
  }

  toggle.addEventListener("click", () => (chat.classList.contains("is-open") ? closeChat() : openChat()));
  closeBtn.addEventListener("click", closeChat);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && chat.classList.contains("is-open")) closeChat();
  });

  // Posts the message plus recent history; resolves to the reply text or throws.
  async function fetchReply(text) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(CHAT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, conversationHistory: history.slice(-HISTORY_LIMIT) }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || typeof data.reply !== "string") {
        throw new Error((data && data.error) || "Chat request failed with status " + res.status);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function setBusy(busy) {
    input.disabled = busy;
    form.querySelector("button[type=submit]").disabled = busy;
    messages.setAttribute("aria-busy", busy ? "true" : "false");
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || input.disabled) return;
    addBubble(text, "user");
    input.value = "";
    setBusy(true);
    const typing = addBubble("Typing…", "bot typing");

    try {
      const data = await fetchReply(text);
      addBubble(data.reply, "bot");
      // Keep the server's fallback apology out of the history Claude sees next time.
      if (!data.fallback) {
        history.push({ role: "user", content: text }, { role: "assistant", content: data.reply });
      }
    } catch (err) {
      console.error("Chat error:", err);
      addBubble(ERROR_REPLY, "bot");
    } finally {
      typing.remove();
      setBusy(false);
      input.focus();
    }
  });
})();

// Motion: hero slideshow and scroll reveals. Skipped when the visitor prefers reduced motion.
(function () {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduceMotion) document.documentElement.classList.add("motion-ok");
  startHeroSlideshow(reduceMotion);
  revealOnScroll(reduceMotion);

  function startHeroSlideshow(reduce) {
    const SLIDE_MS = 6500;
    const slides = document.querySelectorAll(".hero-slide");
    const pauseBtn = document.getElementById("hero-pause");
    if (reduce || slides.length < 2 || !pauseBtn) return;

    let current = 0;
    let timer = null;
    const show = (i) => {
      slides[current].classList.remove("is-active");
      current = i % slides.length;
      slides[current].classList.add("is-active");
    };
    const play = () => { timer = setInterval(() => show(current + 1), SLIDE_MS); };
    const pause = () => { clearInterval(timer); timer = null; };

    pauseBtn.hidden = false;
    pauseBtn.addEventListener("click", () => {
      const paused = !timer;
      paused ? play() : pause();
      pauseBtn.setAttribute("aria-pressed", String(!paused));
      pauseBtn.setAttribute("aria-label", paused ? "Pause photo slideshow" : "Play photo slideshow");
    });
    // Lazy slides only start loading once the slideshow is running.
    slides.forEach((img) => img.removeAttribute("loading"));
    play();
  }

  function revealOnScroll(reduce) {
    const items = document.querySelectorAll(".reveal");
    if (reduce || !("IntersectionObserver" in window)) {
      items.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        io.unobserve(entry.target);
      });
    }, { rootMargin: "0px 0px -10% 0px" });
    items.forEach((el) => io.observe(el));
  }
})();
