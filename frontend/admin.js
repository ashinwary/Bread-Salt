// Staff admin page: lists orders, reservations, enquiries, messages and chat logs from /api/admin.
// The admin password is kept in sessionStorage for this tab only. All values are rendered with textContent.
(function () {
  const TOKEN_KEY = "breadSaltAdminToken";
  const COLUMNS = {
    orders: ["id", "created_at", "name", "phone", "email", "pickup_time", "subtotal_cents", "notes", "status"],
    reservations: ["id", "date", "time", "party_size", "name", "phone", "email", "notes", "status"],
    enquiries: ["id", "created_at", "type", "name", "phone", "email", "event_date", "guests", "details", "status"],
    contact: ["id", "created_at", "name", "phone", "email", "message", "status"],
    chat: ["id", "created_at", "user_message", "reply", "fallback", "error"],
  };
  const LONG_COLUMNS = ["notes", "details", "message", "user_message", "reply", "error"];

  const loginForm = document.getElementById("login-form");
  const tokenInput = document.getElementById("admin-token");
  const loginError = document.getElementById("login-error");
  const dashboard = document.getElementById("dashboard");
  const signOut = document.getElementById("sign-out");
  const tabs = document.querySelectorAll('[role="tab"]');
  const statusFilter = document.getElementById("status-filter");
  const statusFilterLabel = document.getElementById("status-filter-label");
  const refreshBtn = document.getElementById("refresh");
  const setupBtn = document.getElementById("setup-db");
  const statusMsg = document.getElementById("status-msg");
  const table = document.getElementById("records");

  let resource = "orders";

  async function api(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      headers: { ...(options.headers || {}), Authorization: `Bearer ${sessionStorage.getItem(TOKEN_KEY) || ""}` },
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      showLogin("That password was not accepted.");
      throw new Error("Not authorized");
    }
    if (res.status === 429 || (res.status === 503 && /Admin is locked/.test(data.error || ""))) {
      showLogin(data.error);
      throw new Error(data.error);
    }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function showLogin(message) {
    sessionStorage.removeItem(TOKEN_KEY);
    dashboard.hidden = true;
    signOut.hidden = true;
    loginForm.hidden = false;
    loginError.textContent = message || "";
    tokenInput.focus();
  }

  function showDashboard() {
    loginForm.hidden = true;
    dashboard.hidden = false;
    signOut.hidden = false;
    load();
  }

  function formatValue(column, value) {
    if (value === null || value === undefined || value === "") return "";
    if (column === "subtotal_cents") return `$${(value / 100).toFixed(2)}`;
    if (column === "created_at" || column === "pickup_time") {
      return new Date(value).toLocaleString("en-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" });
    }
    if (column === "fallback") return value ? "yes" : "no";
    return String(value);
  }

  function cell(tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }

  function statusSelect(record, statuses) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", `Status for record ${record.id}`);
    statuses.forEach((status) => select.append(new Option(status, status, false, status === record.status)));
    select.addEventListener("change", async () => {
      try {
        await api("/api/admin", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ resource, id: record.id, status: select.value }),
        });
        statusMsg.textContent = `Record ${record.id} set to ${select.value}.`;
      } catch (error) {
        statusMsg.textContent = error.message;
        select.value = record.status;
      }
    });
    return select;
  }

  async function showOrderItems(record, container) {
    const data = await api(`/api/admin?resource=orders&id=${encodeURIComponent(record.id)}`);
    const list = document.createElement("ul");
    list.className = "order-items";
    data.record.items.forEach((item) => {
      const notes = item.notes ? ` (${item.notes})` : "";
      list.append(cell("li", `${item.quantity} × ${item.item_name}, ${item.price_label}${notes}`));
    });
    container.replaceChildren(list);
  }

  function render(data) {
    const columns = COLUMNS[resource];
    const head = document.createElement("tr");
    columns.forEach((column) => head.append(cell("th", column.replace(/_/g, " "))));
    if (resource === "orders") head.append(cell("th", "items"));
    const thead = document.createElement("thead");
    thead.append(head);

    const tbody = document.createElement("tbody");
    data.records.forEach((record) => {
      const row = document.createElement("tr");
      columns.forEach((column) => {
        const td = document.createElement("td");
        if (column === "status" && data.statuses) td.append(statusSelect(record, data.statuses));
        else td.textContent = formatValue(column, record[column]);
        if (LONG_COLUMNS.includes(column)) td.className = "long";
        row.append(td);
      });
      if (resource === "orders") {
        const td = document.createElement("td");
        const button = cell("button", "Show items");
        button.type = "button";
        button.className = "secondary";
        button.addEventListener("click", () => showOrderItems(record, td).catch((e) => { statusMsg.textContent = e.message; }));
        td.append(button);
        row.append(td);
      }
      tbody.append(row);
    });
    table.replaceChildren(thead, tbody);
    statusMsg.textContent = `${data.records.length} record${data.records.length === 1 ? "" : "s"}.`;
  }

  function fillStatusFilter(statuses) {
    const current = statusFilter.value;
    statusFilter.replaceChildren(new Option("All", ""));
    (statuses || []).forEach((status) => statusFilter.append(new Option(status, status)));
    statusFilter.value = statuses && statuses.includes(current) ? current : "";
    statusFilter.hidden = statusFilterLabel.hidden = !statuses;
  }

  async function load() {
    statusMsg.textContent = "Loading…";
    try {
      const params = new URLSearchParams({ resource });
      if (statusFilter.value) params.set("status", statusFilter.value);
      const data = await api(`/api/admin?${params}`);
      fillStatusFilter(data.statuses);
      render(data);
    } catch (error) {
      statusMsg.textContent = error.message;
    }
  }

  // Creates any missing tables and reloads the menu from data/menu.json. Safe to repeat.
  async function setupDatabase() {
    setupBtn.disabled = true;
    statusMsg.textContent = "Setting up the database…";
    try {
      const data = await api("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setup" }),
      });
      statusMsg.textContent = `Database ready: ${data.menus} menus, ${data.items} items.`;
    } catch (error) {
      statusMsg.textContent = error.message;
    } finally {
      setupBtn.disabled = false;
    }
  }

  loginForm.addEventListener("submit", (event) => {
    event.preventDefault();
    sessionStorage.setItem(TOKEN_KEY, tokenInput.value.trim());
    tokenInput.value = "";
    showDashboard();
  });
  signOut.addEventListener("click", () => showLogin());
  refreshBtn.addEventListener("click", load);
  setupBtn.addEventListener("click", setupDatabase);
  statusFilter.addEventListener("change", load);
  tabs.forEach((tab) =>
    tab.addEventListener("click", () => {
      tabs.forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
      resource = tab.dataset.resource;
      statusFilter.value = "";
      load();
    })
  );

  if (sessionStorage.getItem(TOKEN_KEY)) showDashboard();
})();
