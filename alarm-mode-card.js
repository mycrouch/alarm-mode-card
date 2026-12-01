/*
 * Alarm Mode Card v1.2.0
 * A Home Assistant alarm panel card that looks and behaves like the built-in
 * alarm panel, with a pickable icon and label on every arm button.
 * https://github.com/mycrouch/alarm-mode-card
 * MIT License - Jason Crouch
 */
(() => {
  const VERSION = "1.2.0";
  const TAG = "alarm-mode-card";
  const EDITOR_TAG = "alarm-mode-card-editor";
  const DOMAIN = "alarm_control_panel";

  console.info(
    `%c ALARM-MODE-CARD %c v${VERSION} `,
    "color:#fff;background:#c62828;font-weight:700;border-radius:4px 0 0 4px;padding:2px 4px",
    "color:#c62828;background:#fff;font-weight:700;border-radius:0 4px 4px 0;padding:2px 4px"
  );

  // action -> armed state, service, default icon, fallback label
  const ACTIONS = {
    arm_home: { state: "armed_home", service: "alarm_arm_home", icon: "mdi:home", label: "Arm home" },
    arm_away: { state: "armed_away", service: "alarm_arm_away", icon: "mdi:lock", label: "Arm away" },
    arm_night: { state: "armed_night", service: "alarm_arm_night", icon: "mdi:weather-night", label: "Arm night" },
    arm_vacation: { state: "armed_vacation", service: "alarm_arm_vacation", icon: "mdi:airplane", label: "Arm vacation" },
    arm_custom_bypass: { state: "armed_custom_bypass", service: "alarm_arm_custom_bypass", icon: "mdi:shield", label: "Custom bypass" },
    disarm: { state: "disarmed", service: "alarm_disarm", icon: "mdi:shield-off", label: "Disarm" },
  };
  const ARM_ACTIONS = Object.keys(ACTIONS).filter((a) => a !== "disarm");
  const DEFAULT_STATES = ["arm_home", "arm_away"];
  const DISARMED = ["disarmed", "off"];
  const STATE_ICONS = {
    disarmed: "mdi:shield-off",
    off: "mdi:shield-off",
    arming: "mdi:shield-outline",
    pending: "mdi:shield-outline",
    triggered: "mdi:bell-ring",
    unavailable: "mdi:shield-alert-outline",
    unknown: "mdi:shield-alert-outline",
  };
  // [dark, vivid] pairs from the shared gradient-themes palette
  const HUES = {
    disarmed: ["#1c2a33", "#546e7a"],
    armed: ["#0c3524", "#00a86b"],
    pending: ["#3a2f0b", "#b28704"],
    triggered: ["#380d12", "#c62828"],
  };

  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const mixHex = (a, b, t) => {
    const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const [x, y] = [p(a), p(b)];
    return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
  };

  const aliasList = (v) =>
    (Array.isArray(v) ? v : String(v ?? "").split(","))
      .map((s) => String(s).trim().toLowerCase())
      .filter(Boolean);

  const normalise = (config) => {
    const c = { ...config };
    delete c.type;
    return JSON.stringify(c);
  };

  class AlarmModeCard extends HTMLElement {
    static getConfigElement() {
      return document.createElement(EDITOR_TAG);
    }

    static getStubConfig(hass) {
      const entity = Object.keys(hass?.states || {}).find((e) => e.startsWith(DOMAIN + "."));
      return { entity: entity || "", states: [...DEFAULT_STATES] };
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._code = "";
      this._key = "";
    }

    setConfig(config) {
      if (!config || !config.entity || !String(config.entity).startsWith(DOMAIN + ".")) {
        throw new Error("Select an alarm_control_panel entity");
      }
      this._config = { mode_buttons: "auto", style: "default", show_labels: true, ...config };
      const states = Array.isArray(config.states) && config.states.length ? config.states : DEFAULT_STATES;
      this._states = states.filter((s) => ARM_ACTIONS.includes(s));
      this._key = "";
      this._update();
    }

    set hass(hass) {
      this._hass = hass;
      this._update();
    }

    getCardSize() {
      return 3;
    }

    getGridOptions() {
      return { columns: 12, min_columns: 6, rows: "auto" };
    }

    _label(action) {
      const custom = this._config["label_" + action];
      if (custom) return custom;
      const loc = this._hass?.localize?.(`ui.card.alarm_control_panel.${action}`);
      return loc || ACTIONS[action].label;
    }

    _icon(action) {
      return this._config["icon_" + action] || ACTIONS[action].icon;
    }

    // Which arm action does the current entity state belong to?
    // Matches the standard armed state, a custom label, or a listed alias
    // (some integrations report a custom mode by its own name).
    _activeAction(state) {
      const s = String(state).toLowerCase();
      return ARM_ACTIONS.find((a) => {
        if (s === ACTIONS[a].state) return true;
        const label = this._config["label_" + a];
        if (label && s === String(label).toLowerCase()) return true;
        return aliasList(this._config["alias_" + a]).includes(s);
      });
    }

    _update() {
      if (!this._config || !this._hass) return;
      const st = this._hass.states[this._config.entity];
      const key = JSON.stringify([
        st ? [st.state, st.attributes.friendly_name, st.attributes.code_format, st.attributes.code_arm_required] : null,
        this._hass.themes?.darkMode,
        this._hass.locale?.language,
        [...ARM_ACTIONS, "disarm"].map((a) => {
          const e = this._config["check_" + a];
          return e ? this._hass.states[e]?.state ?? null : 0;
        }),
        normalise(this._config),
        (Array.isArray(this._config.doors) ? this._config.doors : []).map((d) =>
          [d.entity, d.secondary].map((e) => (e ? this._hass.states[e]?.state ?? null : 0))),
      ]);
      if (key === this._key) return;
      this._key = key;
      this._render(st);
    }

    _render(st) {
      const cfg = this._config;
      if (!st) {
        this.shadowRoot.innerHTML = `<ha-card><div style="padding:16px">Entity not found: ${esc(cfg.entity)}</div></ha-card>`;
        return;
      }
      const state = st.state;
      const lower = String(state).toLowerCase();
      const unavailable = lower === "unavailable" || lower === "unknown";
      const disarmed = DISARMED.includes(lower);
      const active = this._activeAction(state);
      const transitional = ["arming", "pending", "disarming"].includes(lower);
      const triggered = lower === "triggered";

      if (cfg.layout === "segmented") {
        this._renderSegmented(st, { state, lower, unavailable, disarmed, active, transitional, triggered });
        return;
      }

      // header chip
      const chipIcon = active ? this._icon(active) : STATE_ICONS[lower] || "mdi:shield";
      let chipLabel;
      if (active && cfg["label_" + active]) chipLabel = cfg["label_" + active];
      else chipLabel = this._hass.formatEntityState?.(st) || state;

      // colours
      const hueKey = triggered ? "triggered" : transitional ? "pending" : active ? "armed" : "disarmed";
      const slug = active ? ACTIONS[active].state : lower;
      const fallback = { triggered: "#db4437", pending: "#ff9800", armed: "#4caf50", disarmed: "#9e9e9e" }[hueKey];
      const [dark, vivid] = HUES[hueKey];
      let vars;
      if (cfg.style === "bold") {
        vars = `--amc-bg:linear-gradient(145deg, ${dark} 0%, ${vivid} 130%);--amc-text:#fff;--amc-sub:rgba(255,255,255,.72);--amc-accent:#fff;--amc-line:rgba(255,255,255,.28);--amc-fill:rgba(255,255,255,.16);`;
      } else if (cfg.style === "light") {
        vars = `--amc-bg:linear-gradient(145deg, ${mixHex(vivid, "#ffffff", 0.88)} 0%, ${mixHex(vivid, "#ffffff", 0.62)} 130%);--amc-text:#212121;--amc-sub:rgba(0,0,0,.6);--amc-accent:${mixHex(vivid, "#000000", 0.15)};--amc-line:rgba(0,0,0,.18);--amc-fill:rgba(0,0,0,.07);`;
      } else {
        vars = `--amc-accent:var(--state-alarm_control_panel-${esc(slug)}-color, ${fallback});`;
      }

      // buttons
      const always = cfg.mode_buttons === "always";
      const actions = [];
      if (always || disarmed) actions.push(...this._states);
      if (always || !disarmed) actions.push("disarm");
      const buttons = actions
        .map((a) => {
          const on = a === "disarm" ? always && disarmed : a === active;
          return `<button class="action${on ? " on" : ""}" data-action="${a}" ${unavailable ? "disabled" : ""} title="${esc(this._label(a))}">
            <ha-icon icon="${esc(this._icon(a))}"></ha-icon>${cfg.show_labels === false ? "" : `<span>${esc(this._label(a))}</span>`}
          </button>`;
        })
        .join("");

      // code entry, as the built-in card: only when the panel asks for one
      const fmt = st.attributes.code_format;
      const needCode = !unavailable && fmt && (!disarmed || st.attributes.code_arm_required || always);
      const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "clear"];
      const codeHtml = !needCode
        ? ""
        : `<input class="code" type="password" autocomplete="off" ${fmt === "number" ? 'inputmode="numeric"' : ""} placeholder="${esc(
            this._hass.localize?.("ui.card.alarm_control_panel.code") || "Code"
          )}">` +
          (fmt === "number"
            ? `<div class="keypad">${keys
                .map((k) =>
                  k === ""
                    ? "<span></span>"
                    : `<button class="key" data-key="${k}">${k === "clear" ? '<ha-icon icon="mdi:backspace-outline"></ha-icon>' : k}</button>`
                )
                .join("")}</div>`
            : "");

      // description of the active mode, with an optional health check entity
      const descKey = active || (disarmed ? "disarm" : null);
      let descHtml = "";
      if (descKey && !unavailable) {
        const text = cfg["description_" + descKey];
        const check = cfg["check_" + descKey];
        const cst = check ? this._hass.states[check] : null;
        const bad = check && (!cst || ["off", "unavailable", "unknown"].includes(cst.state));
        if (bad) {
          const cname = cst?.attributes?.friendly_name || check;
          const why = !cst ? "not found" : cst.state === "off" ? "is off" : "is " + cst.state;
          descHtml = `<div class="desc warn"><ha-icon icon="mdi:alert"></ha-icon><span>${esc(text ? text + " — " : "")}${esc(cname)} ${why}</span></div>`;
        } else if (text) {
          descHtml = `<div class="desc"><ha-icon icon="mdi:information-outline"></ha-icon><span>${esc(text)}</span></div>`;
        }
      }

      this.shadowRoot.innerHTML = `
        <style>
          :host { display:block; }
          ha-card {
            --amc-text: var(--primary-text-color);
            --amc-sub: var(--secondary-text-color);
            --amc-line: var(--divider-color, rgba(127,127,127,.3));
            --amc-fill: rgba(127,127,127,.12);
            padding: 12px 16px 16px; height: 100%; box-sizing: border-box;
            color: var(--amc-text); background: var(--amc-bg, var(--ha-card-background, var(--card-background-color)));
            display: flex; flex-direction: column; justify-content: center; gap: 12px;
          }
          .header { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:40px; }
          .name { font-size: var(--ha-card-header-font-size, 24px); line-height:1.2; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
          button { font: inherit; color: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
          .chip {
            display:inline-flex; align-items:center; gap:6px; flex:none; padding:6px 12px 6px 8px; border-radius:999px;
            border:1px solid var(--amc-accent); background: color-mix(in srgb, var(--amc-accent) 16%, transparent);
            font-size:14px; font-weight:500;
          }
          .chip ha-icon { --mdc-icon-size:18px; color: var(--amc-accent); }
          .chip.blink { animation: amc-blink 1s ease-in-out infinite; }
          @keyframes amc-blink { 50% { opacity:.35; } }
          .actions { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:8px; }
          .action {
            display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px;
            padding:10px 4px; min-height:64px; border-radius:12px; border:1px solid var(--amc-line); background:transparent;
            transition: background .15s, border-color .15s;
          }
          .action ha-icon { --mdc-icon-size:28px; }
          .action span { font-size:12px; font-weight:500; letter-spacing:.04em; text-transform:uppercase; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100%; }
          .action:hover { background: var(--amc-fill); }
          .action.on { border-color: var(--amc-accent); background: color-mix(in srgb, var(--amc-accent) 16%, transparent); }
          .action.on ha-icon { color: var(--amc-accent); }
          .action[disabled] { opacity:.4; cursor:default; }
          .desc { display:flex; align-items:flex-start; gap:8px; font-size:13px; line-height:1.35; color: var(--amc-sub); }
          .desc ha-icon { --mdc-icon-size:18px; flex:none; color: var(--amc-accent); }
          .desc.warn { color: var(--amc-text); }
          .desc.warn ha-icon { color: var(--warning-color, #ffa600); }
          .code {
            width:100%; box-sizing:border-box; padding:10px 12px; border-radius:10px; border:1px solid var(--amc-line);
            background: var(--amc-fill); color: inherit; font-size:18px; text-align:center; letter-spacing:.3em; outline:none;
          }
          .code:focus { border-color: var(--amc-accent); }
          .keypad { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:8px; max-width:280px; width:100%; margin:0 auto; }
          .key { height:48px; border-radius:12px; border:1px solid var(--amc-line); background:transparent; font-size:18px; }
          .key:hover { background: var(--amc-fill); }
        </style>
        <ha-card style="${vars}">
          <div class="header">
            <div class="name">${esc(cfg.name ?? st.attributes.friendly_name ?? cfg.entity)}</div>
            <button class="chip${transitional || triggered ? " blink" : ""}" title="${esc(chipLabel)}">
              <ha-icon icon="${esc(chipIcon)}"></ha-icon><span>${esc(chipLabel)}</span>
            </button>
          </div>
          <div class="actions">${buttons}</div>
          ${descHtml}
          ${codeHtml}
        </ha-card>`;

      const root = this.shadowRoot;
      const input = root.querySelector(".code");
      if (input) {
        input.value = this._code;
        input.addEventListener("input", () => (this._code = input.value));
      } else {
        this._code = "";
      }
      root.querySelector(".chip").addEventListener("click", () =>
        this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId: cfg.entity } }))
      );
      root.querySelectorAll(".action").forEach((b) =>
        b.addEventListener("click", () => {
          const data = { entity_id: cfg.entity };
          if (this._code) data.code = this._code;
          this._hass.callService(DOMAIN, ACTIONS[b.dataset.action].service, data);
          this._code = "";
          if (input) input.value = "";
        })
      );
      root.querySelectorAll(".key").forEach((k) =>
        k.addEventListener("click", () => {
          this._code = k.dataset.key === "clear" ? "" : this._code + k.dataset.key;
          if (input) input.value = this._code;
        })
      );
    }

    // ---------------------------------------------------------------
    // layout: segmented. One strip of modes, a status hero, and an
    // optional row of doors and locks. Absent layout = classic card.
    // ---------------------------------------------------------------
    _doorTiles() {
      const list = Array.isArray(this._config.doors) ? this._config.doors : [];
      return list.map((d) => {
        const p = d.entity ? this._hass.states[d.entity] : null;
        const q = d.secondary ? this._hass.states[d.secondary] : null;
        const isLock = (e) => String(e || "").startsWith("lock.");
        const name = d.name || p?.attributes?.friendly_name || d.entity;
        let line1 = "—", line2 = "", cls = "", icon = "mdi:door-closed";
        const pOpen = p && !isLock(d.entity) && p.state === "on";
        const pUnlocked = p && isLock(d.entity) && p.state !== "locked";
        if (p) {
          if (isLock(d.entity)) { line1 = pUnlocked ? "Unlocked" : "Locked"; icon = pUnlocked ? "mdi:lock-open-variant" : "mdi:lock"; }
          else { line1 = pOpen ? "Open" : "Closed"; icon = pOpen ? "mdi:door-open" : "mdi:door-closed"; }
        }
        let qWarn = false, screened = false;
        if (q) {
          if (isLock(d.secondary)) { const u = q.state !== "locked"; line2 = u ? "Unlocked" : "Locked"; qWarn = u; }
          else { const o = q.state === "on"; line2 = o ? "Screen open" : "Screened"; qWarn = o; screened = pOpen && !o; }
        }
        if (!p || p.state === "unavailable") cls = "na";
        else if (pUnlocked || qWarn || (pOpen && !d.secondary)) cls = "warn";
        else if (screened) cls = "screened";
        return { name, line1, line2, cls, icon, entity: d.entity, open: pOpen, screened, warn: cls === "warn" };
      });
    }

    _renderSegmented(st, f) {
      const cfg = this._config;
      const COL = { disarmed: "#2e9d5b", armed: "#f0a400", away: "#e5533d", pending: "#f0a400", triggered: "#e5533d", na: "#8d96a0" };
      const mode = f.active;
      const tone = f.unavailable ? "na" : f.triggered ? "triggered" : f.transitional ? "pending"
        : f.disarmed ? "disarmed" : mode === "arm_away" || mode === "arm_vacation" ? "away" : "armed";
      const col = cfg["color_" + (mode || (f.disarmed ? "disarm" : ""))] || COL[tone];

      const stateLabel = f.disarmed ? (cfg.label_disarm || this._hass.formatEntityState?.(st) || "Disarmed")
        : mode ? this._label(mode) : this._hass.formatEntityState?.(st) || f.state;

      // "since" from last_changed, built from a Date (today shows the time, otherwise the date)
      const since = new Date(st.last_changed);
      const now = new Date();
      const sameDay = since.toDateString() === now.toDateString();
      const h = since.getHours(), mm = String(since.getMinutes()).padStart(2, "0");
      const sinceTxt = sameDay ? `${h % 12 || 12}:${mm}${h < 12 ? "am" : "pm"}`
        : since.toLocaleDateString(this._hass.locale?.language || "en-AU", { day: "numeric", month: "short" });

      const doors = this._doorTiles();
      const warn = doors.filter((d) => d.warn), screened = doors.filter((d) => d.screened);
      let doorTxt = "";
      if (doors.length) {
        if (warn.length) doorTxt = warn.length === 1 ? `${warn[0].name}: ${[warn[0].line1, warn[0].line2].filter(Boolean).join(", ").toLowerCase()}` : `${warn.length} doors need attention`;
        else if (screened.length) doorTxt = `${screened.length} door${screened.length > 1 ? "s" : ""} open behind screen${screened.length > 1 ? "s" : ""}`;
        else doorTxt = "all doors secure";
      }
      const verb = f.triggered ? "Triggered" : f.transitional ? (this._hass.formatEntityState?.(st) || f.state) : f.disarmed ? "Disarmed" : "Armed";
      const sub = [f.unavailable ? "Alarm unavailable" : `${verb} since ${sinceTxt}`, doorTxt].filter(Boolean).join(" · ");

      // modes: disarm first, then the configured arm states; the active one is raised
      const modes = ["disarm", ...this._states];
      const seg = modes.map((a) => {
        const on = a === "disarm" ? f.disarmed : a === mode;
        const label = a === "disarm" ? (cfg.label_disarm || "Off") : this._label(a);
        return `<button class="m${on ? " on" : ""}" data-action="${a}" ${f.unavailable ? "disabled" : ""} title="${esc(label)}">
          <ha-icon icon="${esc(a === "disarm" ? (cfg.icon_disarm || "mdi:shield-check") : this._icon(a))}"></ha-icon><span>${esc(label)}</span></button>`;
      }).join("");

      // description (same rules as the classic layout)
      const descKey = mode || (f.disarmed ? "disarm" : null);
      let descHtml = "";
      if (descKey && !f.unavailable) {
        const text = cfg["description_" + descKey];
        const check = cfg["check_" + descKey];
        const cst = check ? this._hass.states[check] : null;
        const bad = check && (!cst || ["off", "unavailable", "unknown"].includes(cst.state));
        if (bad) {
          const why = !cst ? "not found" : cst.state === "off" ? "is off" : "is " + cst.state;
          descHtml = `<div class="desc warn"><ha-icon icon="mdi:alert"></ha-icon><span>${esc(text ? text + " — " : "")}${esc(cst?.attributes?.friendly_name || check)} ${why}</span></div>`;
        } else if (text) descHtml = `<div class="desc">${esc(text)}</div>`;
      }

      // code entry, as in the classic layout
      const fmt = st.attributes.code_format;
      const needCode = !f.unavailable && fmt && (!f.disarmed || st.attributes.code_arm_required);
      const codeHtml = needCode ? `<input class="code" type="password" autocomplete="off" ${fmt === "number" ? 'inputmode="numeric"' : ""} placeholder="${esc(this._hass.localize?.("ui.card.alarm_control_panel.code") || "Code")}">` : "";

      const doorHtml = doors.length ? `<div class="doors" style="grid-template-columns:repeat(${Math.min(doors.length, 5)},minmax(0,1fr))">${doors.map((d) =>
        `<button class="door ${d.cls}" data-e="${esc(d.entity)}"><span class="ic"><ha-icon icon="${d.icon}"></ha-icon></span><b>${esc(d.name)}</b><span>${esc(d.line1)}</span>${d.line2 ? `<span>${esc(d.line2)}</span>` : ""}</button>`).join("")}</div>` : "";

      const shield = f.disarmed
        ? `<path d="M-6,0 L-1.5,4.5 L6.5,-4" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
        : f.triggered ? `<path d="M0,-7 v8 M0,5 v1" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/>`
        : `<rect x="-5" y="-2" width="10" height="8" rx="1.5" fill="#fff"/><path d="M-3,-2 v-3 a3 3 0 0 1 6 0 v3" stroke="#fff" stroke-width="2" fill="none"/>`;

      this.shadowRoot.innerHTML = `
        <style>
          :host { display:block; }
          ha-card { display:block; container-type:inline-size; padding:14px 16px 16px; box-sizing:border-box; height:100%; color:var(--primary-text-color, #212121); }
          button { font:inherit; color:inherit; cursor:pointer; -webkit-tap-highlight-color:transparent; }
          .head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
          .t { font-size:16px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
          .pill { all:unset; cursor:pointer; display:inline-flex; align-items:center; gap:6px; font-size:13px; padding:5px 11px; border-radius:999px;
            background:color-mix(in srgb, ${col} 13%, transparent); color:${col}; }
          .pill i { width:8px; height:8px; border-radius:50%; background:${col}; }
          .blink { animation:amc-blink 1s ease-in-out infinite; } @keyframes amc-blink { 50% { opacity:.35; } }
          .hero { display:flex; gap:14px; align-items:center; margin:12px 0; }
          .hero svg { flex:none; width:74px; height:62px; }
          .hero .v { font-size:22px; line-height:1.2; }
          .hero .s { font-size:12.5px; color:var(--secondary-text-color, #727272); line-height:1.4; }
          .seg { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:4px; background:rgba(127,127,127,.1); border-radius:14px; padding:4px; }
          .m { all:unset; cursor:pointer; display:flex; flex-direction:column; align-items:center; gap:4px; padding:10px 0 8px; border-radius:11px;
            font-size:12px; color:var(--secondary-text-color, #727272); transition:background .15s, color .15s; }
          .m ha-icon { --mdc-icon-size:22px; }
          .m:hover { background:rgba(127,127,127,.08); }
          .m.on { background:var(--ha-card-background, var(--card-background-color, #fff)); color:${col}; box-shadow:0 1px 3px rgba(0,0,0,.12); }
          .m[disabled] { opacity:.4; cursor:default; }
          .desc { display:flex; gap:8px; font-size:12.5px; line-height:1.4; color:var(--secondary-text-color, #727272); margin:10px 2px 0; }
          .desc.warn ha-icon { --mdc-icon-size:16px; flex:none; color:var(--warning-color, #f0a400); }
          .code { width:100%; box-sizing:border-box; margin-top:10px; padding:10px 12px; border-radius:12px; border:none; background:rgba(127,127,127,.1);
            color:inherit; font-size:18px; text-align:center; letter-spacing:.3em; outline:none; }
          .doors { display:grid; gap:6px; margin-top:12px; }
          .door span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; }
          .door { all:unset; cursor:pointer; display:flex; flex-direction:column; align-items:center; gap:1px; font-size:10.5px; line-height:1.35;
            color:var(--secondary-text-color, #727272); text-align:center; min-width:0; }
          .door b { font-weight:500; font-size:11px; color:var(--primary-text-color, #212121); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; }
          .door .ic { width:34px; height:34px; border-radius:10px; background:rgba(127,127,127,.1); display:grid; place-items:center; margin-bottom:3px; }
          .door .ic ha-icon { --mdc-icon-size:18px; color:#5f6770; }
          .door.screened .ic { background:rgba(61,127,217,.12); } .door.screened .ic ha-icon { color:#3d7fd9; }
          .door.warn .ic { background:rgba(240,164,0,.16); } .door.warn .ic ha-icon { color:#c98500; } .door.warn { color:#c98500; }
          .door.na { opacity:.45; }
          @container (max-width: 360px) {
            .hero svg { width:58px; height:49px; } .hero .v { font-size:19px; }
            .m span { font-size:11px; } .door .ic { width:30px; height:30px; } .door b { font-size:10.5px; } .door { font-size:10px; }
          }
        </style>
        <ha-card>
          <div class="head"><span class="t">${esc(cfg.name ?? st.attributes.friendly_name ?? cfg.entity)}</span>
            <button class="pill${f.transitional || f.triggered ? " blink" : ""}"><i></i>${esc(stateLabel)}</button></div>
          <div class="hero">
            <svg viewBox="0 0 74 62">
              <ellipse cx="37" cy="56" rx="30" ry="5" fill="#000" opacity=".06"/>
              <polygon points="10,34 37,47 37,59 10,46" fill="#fbfbfc"/>
              <polygon points="37,47 64,34 64,46 37,59" fill="#dfe3e7"/>
              <polygon points="44,49 51,45.6 51,53.6 44,57" fill="#aab3bd"/>
              <polygon points="5,35 37,50.5 37,46 37,8" fill="#8a929c"/>
              <polygon points="37,8 37,50.5 69,35" fill="#737b86"/>
              <g transform="translate(37,32) scale(.85)"><path d="M0,-17 L13,-12 V-1 C13,8 7,13 0,16 C-7,13 -13,8 -13,-1 V-12 Z" fill="${col}"/>${shield}</g>
            </svg>
            <div><div class="v">${esc(stateLabel)}</div><div class="s">${esc(sub)}</div></div>
          </div>
          <div class="seg">${seg}</div>
          ${descHtml}
          ${codeHtml}
          ${doorHtml}
        </ha-card>`;

      const root = this.shadowRoot;
      const more = (id) => this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId: id } }));
      const input = root.querySelector(".code");
      if (input) { input.value = this._code; input.addEventListener("input", () => (this._code = input.value)); } else this._code = "";
      root.querySelector(".pill").addEventListener("click", () => more(cfg.entity));
      root.querySelectorAll(".m").forEach((b) => b.addEventListener("click", () => {
        const a = b.dataset.action;
        const on = a === "disarm" ? f.disarmed : a === mode;
        if (on) return;                                   // tapping the active mode does nothing
        const data = { entity_id: cfg.entity };
        if (this._code) data.code = this._code;
        this._hass.callService(DOMAIN, ACTIONS[a].service, data);
        this._code = "";
      }));
      root.querySelectorAll(".door").forEach((d) => d.addEventListener("click", () => d.dataset.e && more(d.dataset.e)));
    }
  }

  class AlarmModeCardEditor extends HTMLElement {
    setConfig(config) {
      const incoming = normalise(config);
      if (this._config && incoming === normalise(this._config)) return; // echo of our own change: keep focus
      this._config = { ...config };
      this._sync();
    }

    set hass(hass) {
      this._hass = hass;
      if (this._form) this._form.hass = hass;
      else this._sync();
    }

    _schema() {
      const all = [...ARM_ACTIONS, "disarm"];
      const section = (title, prefix, selector) => ({
        type: "expandable",
        name: prefix + "section",
        title,
        flatten: true,
        schema: all.map((a) => ({ name: prefix + a, selector: selector(a) })),
      });
      return [
        { name: "entity", required: true, selector: { entity: { domain: DOMAIN } } },
        { name: "name", selector: { text: {} } },
        {
          name: "layout",
          selector: {
            select: {
              mode: "dropdown",
              options: [
                { value: "classic", label: "Classic (like the built-in alarm card)" },
                { value: "segmented", label: "Segmented (mode strip, status and doors)" },
              ],
            },
          },
        },
        {
          name: "states",
          selector: { select: { multiple: true, mode: "list", options: ARM_ACTIONS.map((a) => ({ value: a, label: ACTIONS[a].label })) } },
        },
        {
          name: "mode_buttons",
          selector: {
            select: {
              mode: "dropdown",
              options: [
                { value: "auto", label: "Like the built-in card (arm buttons when disarmed, Disarm when armed)" },
                { value: "always", label: "Always show every button" },
              ],
            },
          },
        },
        {
          name: "style",
          selector: {
            select: {
              mode: "dropdown",
              options: [
                { value: "default", label: "Default (follows theme)" },
                { value: "bold", label: "Bold (dark gradient by state)" },
                { value: "light", label: "Light (pastel gradient by state)" },
              ],
            },
          },
        },
        { name: "show_labels", selector: { boolean: {} } },
        section("Icons", "icon_", (a) => ({ icon: { placeholder: ACTIONS[a].icon } })),
        section("Labels", "label_", () => ({ text: {} })),
        section("Extra states that count as this mode (comma separated)", "alias_", () => ({ text: {} })),
        section("Description shown while a mode is active", "description_", () => ({ text: {} })),
        section("Entity that must be on for the description to hold (optional)", "check_", () => ({ entity: {} })),
        { name: "doors", selector: { object: {} } },
      ];
    }

    _label(s) {
      const fixed = {
        entity: "Alarm entity",
        name: "Name (optional)",
        states: "Arm modes",
        mode_buttons: "Button behaviour",
        style: "Style (classic layout)",
        layout: "Layout",
        doors: "Doors and locks (segmented layout): list of entity, secondary, name",
        show_labels: "Show labels under icons",
      };
      if (fixed[s.name]) return fixed[s.name];
      const m = /^(icon|label|alias|description|check)_(.+)$/.exec(s.name || "");
      if (m && m[2] === "disarm" && (m[1] === "description" || m[1] === "check")) return "Disarmed";
      return m && ACTIONS[m[2]] ? ACTIONS[m[2]].label : s.title || s.name;
    }

    _sync() {
      if (!this._hass || !this._config) return;
      if (!this._form) {
        this._form = document.createElement("ha-form");
        this._form.computeLabel = (s) => this._label(s);
        this._form.addEventListener("value-changed", (ev) => {
          ev.stopPropagation();
          const v = { ...ev.detail.value };
          // defensive: un-nest any expandable section that arrived nested
          ["icon_section", "label_section", "alias_section", "description_section", "check_section"].forEach((k) => {
            if (v[k] && typeof v[k] === "object") Object.assign(v, v[k]);
            delete v[k];
          });
          const next = { type: this._config.type, ...v };
          Object.keys(next).forEach((k) => {
            if (next[k] === "" || next[k] === null || next[k] === undefined) delete next[k];
          });
          this._config = next;
          this.dispatchEvent(new CustomEvent("config-changed", { bubbles: true, composed: true, detail: { config: next } }));
        });
        this.appendChild(this._form);
      }
      this._form.hass = this._hass;
      this._form.schema = this._schema();
      this._form.data = { layout: "classic", mode_buttons: "auto", style: "default", show_labels: true, states: DEFAULT_STATES, ...this._config };
    }
  }

  if (!customElements.get(TAG)) customElements.define(TAG, AlarmModeCard);
  if (!customElements.get(EDITOR_TAG)) customElements.define(EDITOR_TAG, AlarmModeCardEditor);

  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === TAG)) {
    window.customCards.push({
      type: TAG,
      name: "Alarm Mode Card",
      description: "The built-in alarm panel, with your own icon and label on every arm button.",
      preview: true,
      documentationURL: "https://github.com/mycrouch/alarm-mode-card",
    });
  }
})();
