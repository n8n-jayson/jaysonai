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
      context: "Sample missed call · 19:42, after hours",
      details: [
        "Missed call logged at 19:42",
        "Mia · next-shift front desk (sample)",
        "Callback due next day, 09:15",
      ],
      outcome: "Callback pending · Due 09:15",
      note: "Mia (fictional) owns this callback. No call outcome or appointment has been confirmed. The task stays pending until the front desk logs the outcome.",
      pendingAction: true,
    },
    {
      context: "Sample website request · After hours",
      details: [
        "Online request received",
        "Next-shift front desk",
        "Review request and confirm",
      ],
      outcome: "Queued for next shift",
      note: "The next shift can see the pending request. It stays pending until staff review it and log the outcome.",
      pendingAction: true,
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
    const complete = finished === rows.length;
    rows.forEach((row, index) => {
      const state =
        scene.pendingAction && index === rows.length - 1 && finished >= index
          ? "pending"
          : index < finished
          ? "done"
          : animate && index === finished
            ? "working"
            : "waiting";
      row.dataset.state = state;
      row.querySelector(".agency-status").textContent =
        state === "done"
          ? "Done"
          : state === "pending"
            ? "Pending"
            : state === "working"
              ? "Running"
              : "Ready";
    });

    outcome.dataset.ready = String(complete && !scene.pendingAction);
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
