const sampleWorkflows = {
  overview: [
    {
      context: "Property viewing inquiry",
      details: ["Subdivision page", "Project agent", "Site viewing calendar"],
      outcome: "Owner assigned",
      note: "The agent sees the inquiry, source and next step in one place.",
    },
  ],
  realEstate: [
    {
      context: "Sample Project A · Agent available",
      details: [
        "Project A landing page",
        "Project A agent",
        "Project A viewing calendar",
      ],
      outcome: "Viewing handoff ready",
      note: "The assigned agent can follow up with the right viewing link.",
    },
    {
      context: "Sample Project B · Agent unavailable",
      details: [
        "Project B landing page",
        "Brokerage backup queue",
        "Project B viewing calendar",
      ],
      outcome: "Backup owner notified",
      note: "The backup queue receives the inquiry with Project B and its source intact.",
    },
  ],
  dental: [
    {
      context: "Sample missed call · Front desk on shift",
      details: [
        "Missed call logged",
        "On-shift front desk",
        "Return call and log outcome",
      ],
      outcome: "Callback task ready",
      note: "The front desk owns the callback and confirms the visit if the caller is reached.",
    },
    {
      context: "Sample website request · After hours",
      details: [
        "Online request received",
        "Next-shift front desk",
        "Review request and confirm",
      ],
      outcome: "Queued for next shift",
      note: "The next shift can see the pending request and take ownership.",
    },
  ],
};

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

for (const demo of document.querySelectorAll("[data-agency-demo]")) {
  const workflows = sampleWorkflows[demo.dataset.agencyDemo];
  const controls = demo.querySelector("[data-demo-controls]");
  const select = demo.querySelector("[data-scenario]");
  const play = demo.querySelector("[data-run]");
  const rows = [...demo.querySelectorAll("[data-workflow-step]")];
  const source = demo.querySelector("[data-context]");
  const outcome = demo.querySelector("[data-outcome]");
  const title = outcome.querySelector("strong");
  const note = outcome.querySelector("p");
  let timer;
  let completed = 0;

  function showScenario() {
    const scene = workflows[Number(select?.value ?? 0)];
    source.textContent = scene.context;
    rows.forEach((row, index) => {
      row.querySelector("small").textContent = scene.details[index];
    });
    return scene;
  }

  function showStage(scene, finished, animate) {
    rows.forEach((row, index) => {
      const state =
        index < finished
          ? "done"
          : animate && index === finished
            ? "working"
            : "waiting";
      row.dataset.state = state;
      row.querySelector(".agency-status").textContent =
        state === "done" ? "Done" : state === "working" ? "Running" : "Ready";
    });

    const complete = finished === rows.length;
    outcome.dataset.ready = String(complete);
    title.textContent = complete
      ? scene.outcome
      : animate
        ? "Running sample inquiry"
        : "Ready for a sample inquiry";
    note.textContent = complete
      ? scene.note
      : animate
        ? "The inquiry moves from capture to the next action."
        : "Run the demo to follow this handoff.";
    if (play)
      play.textContent = complete || animate ? "Replay demo" : "Run demo";
  }

  function run() {
    clearTimeout(timer);
    const scene = showScenario();
    completed = reducedMotion.matches ? rows.length : 0;

    function advance() {
      showStage(scene, completed, true);
      if (completed === rows.length) return;
      timer = setTimeout(() => {
        completed += 1;
        advance();
      }, 530);
    }

    advance();
  }

  if (controls) {
    controls.hidden = false;
    showStage(showScenario(), completed, false);
    select.addEventListener("change", () => {
      clearTimeout(timer);
      completed = 0;
      showStage(showScenario(), completed, false);
      run();
    });
    play.addEventListener("click", run);
  } else if (!reducedMotion.matches && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        run();
      },
      { threshold: 0.55 },
    );
    observer.observe(demo);
  }

  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches && timer !== undefined) run();
  });
}
