const menuButton = document.querySelector(".menu-toggle");
const menu = document.querySelector(".nav-menu");

if (menuButton && menu) {
  menuButton.addEventListener("click", () => {
    const expanded = menuButton.getAttribute("aria-expanded") === "true";
    menuButton.setAttribute("aria-expanded", String(!expanded));
    menuButton.setAttribute("aria-label", expanded ? "Abrir menu" : "Fechar menu");
    menu.classList.toggle("is-open", !expanded);
  });

  menu.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a")) {
      menu.classList.remove("is-open");
      menuButton.setAttribute("aria-expanded", "false");
      menuButton.setAttribute("aria-label", "Abrir menu");
    }
  });
}

const revealElements = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  revealElements.forEach((element) => revealObserver.observe(element));
} else {
  revealElements.forEach((element) => element.classList.add("is-visible"));
}

const yearElement = document.querySelector("#current-year");
if (yearElement) yearElement.textContent = String(new Date().getFullYear());

const tradeTabList = document.querySelector('[role="tablist"][aria-label="Temas do guia"]');
if (tradeTabList) {
  const tabs = Array.from(tradeTabList.querySelectorAll('[role="tab"]'));
  const panels = tabs
    .map((tab) => document.getElementById(tab.getAttribute("aria-controls") || ""))
    .filter((panel) => panel instanceof HTMLElement);
  const updateTabOrientation = () => {
    const orientation = window.matchMedia("(max-width: 680px)").matches ? "horizontal" : "vertical";
    tradeTabList.setAttribute("aria-orientation", orientation);
  };

  const updatePanelVideos = (activePanelId) => {
    document.querySelectorAll("[data-trade-video]").forEach((video) => {
      if (!(video instanceof HTMLVideoElement)) return;
      const active = video.closest('[role="tabpanel"]')?.id === activePanelId;
      if (!active) {
        video.pause();
        return;
      }
      const sources = Array.from(video.querySelectorAll("source[data-src]"));
      if (sources.length > 0) {
        let needsLoad = false;
        sources.forEach((source) => {
          if (!source.hasAttribute("src")) {
            source.src = source.dataset.src;
            needsLoad = true;
          }
        });
        if (needsLoad) video.load();
      } else if (!video.src && video.dataset.src) {
        video.src = video.dataset.src;
        video.load();
      }
      video.play().catch(() => {
        video.dataset.playbackUnavailable = "true";
      });
    });
  };

  const activateTab = (tab, moveFocus = false, scrollToWorkspace = false) => {
    const activePanelId = tab.getAttribute("aria-controls");
    tabs.forEach((item) => {
      const selected = item === tab;
      item.classList.toggle("is-active", selected);
      item.setAttribute("aria-selected", String(selected));
      item.tabIndex = selected ? 0 : -1;
    });
    panels.forEach((panel) => {
      const selected = panel.id === activePanelId;
      panel.hidden = !selected;
      panel.classList.toggle("is-active", selected);
    });
    updatePanelVideos(activePanelId);
    if (moveFocus) tab.focus();
    window.history.replaceState(null, "", `#guia-${tab.dataset.tabKey}`);
    if (scrollToWorkspace) {
      document.querySelector("#trade-workspace")?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
    }
  };

  const tabForCurrentHash = () =>
    tabs.find((tab) => `#guia-${tab.dataset.tabKey}` === window.location.hash);
  const requestedTab = tabForCurrentHash();
  activateTab(requestedTab || tabs[0]);
  window.addEventListener("hashchange", () => {
    const tab = tabForCurrentHash();
    if (tab) activateTab(tab);
  });
  updateTabOrientation();
  window.addEventListener("resize", updateTabOrientation);

  tradeTabList.addEventListener("click", (event) => {
    const tab = event.target instanceof Element
      ? event.target.closest('[role="tab"]')
      : null;
    if (tab instanceof HTMLButtonElement && tabs.includes(tab)) activateTab(tab, false, true);
  });

  tradeTabList.addEventListener("keydown", (event) => {
    const currentTab = event.target instanceof HTMLButtonElement
      ? event.target
      : null;
    if (!currentTab || !tabs.includes(currentTab)) return;

    let nextIndex = tabs.indexOf(currentTab);
    const orientation = tradeTabList.getAttribute("aria-orientation");
    if (orientation === "vertical" && event.key === "ArrowDown") nextIndex += 1;
    else if (orientation === "vertical" && event.key === "ArrowUp") nextIndex -= 1;
    else if (orientation === "horizontal" && event.key === "ArrowRight") nextIndex += 1;
    else if (orientation === "horizontal" && event.key === "ArrowLeft") nextIndex -= 1;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else return;

    event.preventDefault();
    const nextTab = tabs[(nextIndex + tabs.length) % tabs.length];
    activateTab(nextTab, true, true);
  });
}

const fxRates = document.querySelector("#fx-rates");
const fxStatus = document.querySelector("#fx-status");
const fxRefresh = document.querySelector("#fx-refresh");

if (fxRates instanceof HTMLElement && fxStatus instanceof HTMLElement && fxRefresh instanceof HTMLButtonElement) {
  const formatFxValue = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  });
  const formatFxTime = (value) => {
    const normalized = String(value).replace(" ", "T").replace(/\.\d+$/, "");
    const withTimezone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(normalized)
      ? normalized
      : `${normalized}-03:00`;
    const date = new Date(withTimezone);
    if (Number.isNaN(date.getTime())) return "Horário não disponível";
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "medium",
    }).format(date);
  };
  let hasQuotes = false;
  let fetchingQuotes = false;

  const renderFxQuotes = (quotes) => {
    fxRates.replaceChildren();
    quotes.forEach((quote) => {
      const card = document.createElement("article");
      card.className = "fx-rate-card";

      const heading = document.createElement("div");
      heading.className = "fx-rate-card-head";
      const titleBlock = document.createElement("div");
      const title = document.createElement("h3");
      title.textContent = quote.code;
      const name = document.createElement("p");
      name.textContent = quote.name;
      titleBlock.append(title, name);
      const badge = document.createElement("span");
      badge.className = "fx-rate-badge";
      badge.textContent = "PTAX";
      heading.append(titleBlock, badge);

      const unit = document.createElement("p");
      unit.className = "fx-rate-unit";
      unit.textContent = "REAIS POR 1 UNIDADE";
      const values = document.createElement("div");
      values.className = "fx-rate-values";
      [
        ["Compra", quote.buy],
        ["Venda", quote.sell],
      ].forEach(([label, amount]) => {
        const row = document.createElement("div");
        const rowLabel = document.createElement("span");
        rowLabel.textContent = label;
        const rowValue = document.createElement("strong");
        rowValue.textContent = formatFxValue.format(amount);
        row.append(rowLabel, rowValue);
        values.append(row);
      });

      const foot = document.createElement("div");
      foot.className = "fx-rate-card-foot";
      const timestamp = document.createElement("span");
      timestamp.textContent = `Boletim: ${formatFxTime(quote.timestamp)}`;
      const bulletin = document.createElement("span");
      bulletin.textContent = `Tipo: ${quote.bulletin}`;
      foot.append(timestamp, bulletin);
      card.append(heading, unit, values, foot);
      fxRates.append(card);
    });
    fxRates.setAttribute("aria-busy", "false");
    hasQuotes = true;
  };

  const refreshFxQuotes = async () => {
    if (fetchingQuotes) return;
    fetchingQuotes = true;
    fxRefresh.disabled = true;
    fxStatus.textContent = "Consultando o último boletim do Banco Central…";
    if (!hasQuotes) fxRates.setAttribute("aria-busy", "true");

    try {
      const response = await fetch("/api/cambio", { headers: { Accept: "application/json" } });
      let data;
      try {
        data = await response.json();
      } catch {
        throw new Error("A API de cotações retornou uma resposta inválida.");
      }
      if (!response.ok) {
        throw new Error(data.error || "Não foi possível consultar as cotações do Banco Central.");
      }
      const validQuotes = Array.isArray(data.quotes)
        && data.quotes.length > 0
        && data.quotes.length <= 5
        && data.quotes.every((quote) =>
          quote &&
          typeof quote.code === "string" &&
          typeof quote.name === "string" &&
          typeof quote.timestamp === "string" &&
          typeof quote.bulletin === "string" &&
          Number.isFinite(quote.buy) &&
          Number.isFinite(quote.sell));
      if (!validQuotes) throw new Error("A API não retornou o formato esperado para as cotações.");

      renderFxQuotes(data.quotes);
      fxStatus.textContent = `Última consulta ao Banco Central: ${formatFxTime(data.retrieved_at)}. A PTAX de fechamento é atualizada automaticamente em dias úteis.`;
    } catch (error) {
      const errorMessage = error instanceof Error
        ? error.message
        : "Não foi possível consultar as cotações do Banco Central.";
      fxStatus.textContent = hasQuotes
        ? `${errorMessage} Os valores exibidos permanecem no boletim indicado em cada moeda.`
        : errorMessage;
      if (!hasQuotes) {
        const message = document.createElement("p");
        message.className = "fx-error";
        message.textContent = `${fxStatus.textContent} Verifique se a API está disponível e tente novamente.`;
        fxRates.replaceChildren(message);
        fxRates.setAttribute("aria-busy", "false");
      }
    } finally {
      fetchingQuotes = false;
      fxRefresh.disabled = false;
    }
  };

  fxRefresh.addEventListener("click", refreshFxQuotes);
  refreshFxQuotes();
  window.setInterval(() => {
    if (document.visibilityState === "visible") refreshFxQuotes();
  }, 15 * 60 * 1000);
}

const backgroundFilms = document.querySelectorAll(".hero-video, .trade-film");
backgroundFilms.forEach((film) => {
  if (!(film instanceof HTMLVideoElement)) return;
  const playButton = film.matches(".trade-film")
    ? document.querySelector(".trade-film-play")
    : null;
  const playFilm = () => {
    film.play().then(() => {
      delete film.dataset.playbackUnavailable;
      if (playButton instanceof HTMLButtonElement) playButton.hidden = true;
    }).catch(() => {
      film.dataset.playbackUnavailable = "true";
      if (playButton instanceof HTMLButtonElement) playButton.hidden = false;
    });
  };
  if (playButton instanceof HTMLButtonElement) {
    playButton.addEventListener("click", playFilm);
  }
  playFilm();
});
