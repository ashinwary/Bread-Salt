// Bread & Salt frontend logic
// Chat widget: UI only. Replies with a fixed mock message; no API calls yet.

// Mobile nav: close the CSS-only dropdown after a link is tapped.
(function () {
  const navToggle = document.getElementById("nav-toggle");
  if (!navToggle) return;
  document.querySelectorAll(".site-nav a").forEach((link) =>
    link.addEventListener("click", () => { navToggle.checked = false; })
  );
})();

(function () {
  const MOCK_REPLY = "Hi! I’m Bread & Salt. My AI brain isn’t connected yet.";
  const REPLY_DELAY_MS = 600;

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

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    addBubble(text, "user");
    input.value = "";
    const typing = addBubble("Typing…", "bot typing");
    setTimeout(() => {
      typing.remove();
      addBubble(MOCK_REPLY, "bot");
    }, REPLY_DELAY_MS);
  });
})();
