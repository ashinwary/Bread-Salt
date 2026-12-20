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

  // Shown when the chat first opens; not sent to the backend.
  const GREETINGS = [
    "Hello, and welcome to Bread & Salt. I’m Sarah, the automated assistant. I can help with the menu, hours, ordering, reservations and catering.",
    "سلام! چطور می‌توانم کمک‌تان کنم؟",
    "سلام! څنګه مرسته درسره کولی شم؟",
    "السلام علیکم! میں آپ کی کیا مدد کر سکتی ہوں؟",
  ];

  // Successful exchanges only, as { role: "user" | "assistant", content }.
  const history = [];

  const chat = document.getElementById("chat");
  const toggle = document.getElementById("chat-toggle");
  const closeBtn = document.getElementById("chat-close");
  const win = document.getElementById("chat-window");
  const messages = document.getElementById("chat-messages");
  const form = document.getElementById("chat-form");
  const input = document.getElementById("chat-input");
  const suggestions = document.getElementById("chat-suggestions");
  if (!chat || !win || !form) return;

  function openChat() {
    win.hidden = false;
    if (!messages.hasChildNodes()) GREETINGS.forEach((line) => addBubble(line, "bot"));
    requestAnimationFrame(() => chat.classList.add("is-open")); // let the slide-up transition run
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-label", "Close chat");
    input.focus();
  }

  function closeChat({ returnFocus = true } = {}) {
    chat.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Open chat");
    setTimeout(() => { if (!chat.classList.contains("is-open")) win.hidden = true; }, 250);
    if (returnFocus) toggle.focus();
  }

  // Keeps phone numbers on one line and in left-to-right order inside Dari, Pashto and Urdu text.
  function appendWithPhones(bubble, text) {
    text.split(/(\+?\d[\d\-() ]{5,}\d)/).forEach((part, index) => {
      if (index % 2 === 0) return bubble.append(part);
      const phone = document.createElement("span");
      phone.className = "chat-phone";
      phone.dir = "ltr";
      phone.textContent = part;
      bubble.append(phone);
    });
  }

  // Adds text with https links made clickable. Text nodes only, so nothing is parsed as HTML.
  function appendWithLinks(bubble, text) {
    text.split(/(https:\/\/[^\s<>()،۔]+)/).forEach((part) => {
      if (!part.startsWith("https://")) return appendWithPhones(bubble, part);
      const url = part.replace(/[.,;:!?]+$/, "");
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = url;
      bubble.append(link, part.slice(url.length));
    });
  }

  function addBubble(text, who) {
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble " + who;
    bubble.dir = "auto"; // Dari, Pashto and Urdu read right to left
    if (who === "bot") appendWithLinks(bubble, text);
    else bubble.textContent = text;
    messages.appendChild(bubble);
    messages.scrollTop = messages.scrollHeight;
    return bubble;
  }

  toggle.addEventListener("click", () => (chat.classList.contains("is-open") ? closeChat() : openChat()));
  closeBtn.addEventListener("click", () => closeChat());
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
    suggestions.querySelectorAll("button").forEach((button) => { button.disabled = busy; });
    form.querySelector("button[type=submit]").disabled = busy;
    messages.setAttribute("aria-busy", busy ? "true" : "false");
  }

  suggestions.addEventListener("click", (e) => {
    if (e.target.closest("button")) sendMessage(e.target.closest("button").textContent.trim());
    else if (e.target.closest("a")) closeChat({ returnFocus: false }); // the link opens the catering form on the page
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage(input.value.trim());
  });

  async function sendMessage(text) {
    if (!text || input.disabled) return;
    addBubble(text, "user");
    input.value = "";
    setBusy(true);
    const typing = addBubble("Typing…", "bot typing");

    try {
      const data = await fetchReply(text);
      addBubble(data.reply, "bot");
      // Keep built-in (non-Claude) answers out of the history Claude sees next time.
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
  }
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

// Reservation, catering/event and contact forms: tabs, links that open a tab, and sending to the API.
// Requests are reviewed by staff on /admin.html. All messages are set with textContent.
(function () {
  const card = document.querySelector(".form-card");
  if (!card) return;
  const tabs = Array.from(card.querySelectorAll('[role="tab"]'));
  const forms = Array.from(card.querySelectorAll(".site-form"));
  const REQUEST_TIMEOUT_MS = 20000;
  const NETWORK_ERROR = "We couldn’t send that just now. Please check your connection and try again, or call us at 905-277-2521.";

  function showTab(id) {
    tabs.forEach((tab) => {
      const selected = tab.getAttribute("aria-controls") === id;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    forms.forEach((form) => { form.hidden = form.id !== id; });
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => showTab(tab.getAttribute("aria-controls")));
    tab.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      const next = tabs[(index + step + tabs.length) % tabs.length];
      next.focus();
      showTab(next.getAttribute("aria-controls"));
    });
  });

  // Links such as "Reserve" or "Plan your catering" open the matching form.
  document.querySelectorAll("[data-form-tab]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      const id = link.dataset.formTab;
      showTab(id);
      const type = link.dataset.enquiryType;
      if (type) {
        const radio = document.querySelector(`#enquire input[name="type"][value="${type}"]`);
        if (radio) radio.checked = true;
      }
      const navToggle = document.getElementById("nav-toggle");
      if (navToggle) navToggle.checked = false;
      history.replaceState(null, "", `#${id}`);
      card.scrollIntoView({ block: "start" });
      const firstField = document.querySelector(`#${id} input:not([type="radio"]):not([tabindex="-1"])`);
      if (firstField) firstField.focus({ preventScroll: true });
    });
  });

  const hashTarget = location.hash.slice(1);
  if (forms.some((form) => form.id === hashTarget)) showTab(hashTarget);

  // Dates can't be in the past (local date, YYYY-MM-DD).
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  document.querySelectorAll("[data-min-today]").forEach((input) => { input.min = today; });

  function setStatus(form, text, kind) {
    const status = form.querySelector(".form-status");
    status.textContent = text;
    status.className = `form-status${kind ? ` is-${kind}` : ""}`;
  }

  function clearErrors(form) {
    form.querySelectorAll(".field-error").forEach((el) => el.remove());
    form.querySelectorAll('[aria-invalid="true"]').forEach((el) => {
      el.removeAttribute("aria-invalid");
      const describedBy = (el.getAttribute("aria-describedby") || "").split(" ").filter((id) => !id.endsWith("-error"));
      if (describedBy.length) el.setAttribute("aria-describedby", describedBy.join(" "));
      else el.removeAttribute("aria-describedby");
    });
  }

  function showFieldError(form, name, message) {
    const input = form.elements[name];
    if (!input || input instanceof RadioNodeList) return false;
    const error = document.createElement("p");
    error.className = "field-error";
    error.id = `${input.id}-error`;
    error.textContent = message.charAt(0).toUpperCase() + message.slice(1);
    input.insertAdjacentElement("afterend", error);
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", `${input.getAttribute("aria-describedby") || ""} ${error.id}`.trim());
    return true;
  }

  // Browser checks plus "phone or email" where both are optional. Returns true when the form can be sent.
  function validate(form) {
    let valid = true;
    Array.from(form.elements).forEach((el) => {
      if (!el.name || el.name === "website" || el.type === "radio" || el.checkValidity()) return;
      showFieldError(form, el.name, el.validationMessage);
      valid = false;
    });
    const phone = form.elements.phone;
    const email = form.elements.email;
    if (phone && email && !phone.required && !phone.value.trim() && !email.value.trim()) {
      showFieldError(form, "phone", "Please give a phone number or an email address.");
      valid = false;
    }
    return valid;
  }

  const NUMBER_FIELDS = ["partySize", "guests"];

  function formToJson(form) {
    const body = {};
    new FormData(form).forEach((value, key) => {
      const text = String(value).trim();
      if (text === "") return;
      body[key] = NUMBER_FIELDS.includes(key) ? Number(text) : text;
    });
    return body;
  }

  async function send(form) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(form.dataset.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formToJson(form)),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  forms.forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearErrors(form);
      setStatus(form, "");
      if (!validate(form)) {
        setStatus(form, "Please check the highlighted fields.", "error");
        const firstInvalid = form.querySelector('[aria-invalid="true"]');
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      setStatus(form, "Sending…");
      try {
        const { ok, data } = await send(form);
        if (ok) {
          form.reset();
          form.querySelectorAll("[data-min-today]").forEach((input) => { input.min = today; });
          setStatus(form, data.message || "Thanks! We received your request.", "success");
          return;
        }
        const fieldErrors = data.fields || {};
        Object.entries(fieldErrors).forEach(([name, message]) => {
          showFieldError(form, name, String(message).replace(new RegExp(`^${name}\\s+(?=(must|is|cannot)\\b)`), ""));
        });
        setStatus(form, data.error || NETWORK_ERROR, "error");
      } catch {
        setStatus(form, NETWORK_ERROR, "error");
      } finally {
        button.disabled = false;
      }
    });
  });
})();

// Gallery reels: swap the poster for Instagram's player only when a visitor taps it.
// Without JavaScript the link simply opens the reel on Instagram.
(function () {
  // Instagram's player is a 4:5 video plus about 210px of header and footer.
  function fitReelFrame(frame) {
    frame.style.height = Math.round(frame.clientWidth * 1.25 + 210) + "px";
  }

  function playReel(link) {
    const id = link.dataset.reelId;
    if (!/^[A-Za-z0-9_-]+$/.test(id)) return false;
    const frame = document.createElement("iframe");
    frame.className = "reel-frame";
    frame.src = "https://www.instagram.com/reel/" + id + "/embed/";
    frame.title = "Instagram video: " + (link.parentElement.querySelector("figcaption") || {}).textContent;
    frame.allow = "autoplay; encrypted-media; picture-in-picture";
    frame.setAttribute("allowfullscreen", "");
    link.replaceWith(frame);
    fitReelFrame(frame);
    frame.focus();
    return true;
  }

  // On phones the tiles are too narrow for the player, so the link opens Instagram (or its app) instead.
  const phone = window.matchMedia("(max-width: 560px)");

  document.querySelectorAll(".reel-link[data-reel-id]").forEach(function (link) {
    link.addEventListener("click", function (e) {
      if (!phone.matches && playReel(link)) e.preventDefault();
    });
  });

  window.addEventListener("resize", function () {
    document.querySelectorAll(".reel-frame").forEach(fitReelFrame);
  });
})();
