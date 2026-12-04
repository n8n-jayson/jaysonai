/* JT Flowops home page: the tool wall, the job post check and the nav's section marker.
   Everything runs in the browser. The job post check sends nothing anywhere and stores nothing. */
(function () {
  'use strict';

  /* ------------------------------------------------------------ tool wall */
  document.querySelectorAll('[data-tw]').forEach(function (wall) {
    var tiles = [].slice.call(wall.querySelectorAll('.tw__tile'));
    var nameEl = wall.querySelector('[data-tw-name]');
    var textEl = wall.querySelector('[data-tw-text]');
    function show(tile) {
      tiles.forEach(function (t) { t.setAttribute('aria-pressed', String(t === tile)); });
      nameEl.textContent = tile.querySelector('.tw__name').textContent;
      textEl.textContent = tile.getAttribute('data-tw-desc');
    }
    var fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    tiles.forEach(function (t) {
      t.addEventListener('click', function () { show(t); });
      t.addEventListener('focus', function () { show(t); });
      t.addEventListener('mouseenter', function () { if (fine.matches) show(t); });
    });
  });

  /* ------------------------------------------------------------ job post check
     Each rule: the bucket, a label, what to look for, a note in plain words, and an optional page. */
  var RULES = [
    // where my work matches
    ['match', 'GoHighLevel', /\b(go ?high ?level|ghl|high ?level|lead ?connector)\b/, 'Most of my client work happens in GoHighLevel agency accounts.', 'import-audit.html'],
    ['match', 'Snapshots and new client accounts', /\b(snapshots?|sub-?accounts?|account set-?ups?|onboard(ing)? (new )?clients?|client onboarding)\b/, 'I import snapshots and keep each workflow a draft until it is checked.', 'import-audit.html'],
    ['match', 'Workflows and automations', /\b(workflows?|automations?|automate|automating)\b/, 'GoHighLevel and n8n workflows, tested on every path before they go live.'],
    ['match', 'Pipelines and CRM', /\b(pipelines?|opportunit(y|ies)|crm|deal stages?|lead stages?)\b/, 'Pipelines, including a stage gate that sends incomplete cards back.', 'stage-gate.html'],
    ['match', 'Email and SMS follow-up', /\b(nurture|drip|follow-?ups?|reminders?|email (and|&) sms|sms (and|&) email|email sequences?|sms sequences?|text sequences?|email campaigns?|sms campaigns?)\b/, 'Fixed-date reminders, a waitlist and a consent check for a law firm seminar.', 'seminar.html'],
    ['match', 'Calendars and booking', /\b(calendars?|appointments?|bookings?|scheduling)\b/, 'Calendars and booking flows set to the client\'s team.'],
    ['match', 'A2P 10DLC registration', /\b(a2p|10dlc|lc phone|sms compliance)\b/, 'A2P registration for client accounts.'],
    ['match', 'Conversation AI and chat bots', /\b(conversation ai|chat ?bots?|whatsapp|ai (chat|agents?|bots?|assistants?))\b/, 'WhatsApp Conversation AI bots in GoHighLevel that capture and qualify leads.'],
    ['match', 'n8n', /\bn8n\b/, 'Six n8n workflows in production; 4 of about 765 runs failed in one week.', 'job-search-system.html'],
    ['match', 'AI models and prompts', /\b(ai|llms?|gpt|openai|chatgpt|claude|anthropic|groq|gemini|prompts?|prompting)\b/, 'AI scoring and drafting in n8n, and a scheduled Claude agent on an ops board.', 'ops-dashboard.html'],
    ['match', 'Airtable', /\bairtable\b/, 'The base my n8n workflows read and write.', 'job-search-system.html'],
    ['match', 'Slack', /\bslack\b/, 'The ops agent reads the team\'s Slack; the job search posts to it.'],
    ['match', 'Webhooks and APIs', /\b(webhooks?|apis?|integrations?|integrate|integrating)\b/, 'Webhooks and API calls between GoHighLevel, n8n and the tools around them.'],
    ['match', 'Operations and project management', /\b(operations|ops|project manage(r|ment)|task management|coordinat(e|ing|or|ion)|sops?|standard operating|process(es)? improvement|team management|manag(e|ing) (a |the )?team)\b/, 'Operations manager for a nine-person agency: one board, three SOPs, an AI agent.', 'ops-dashboard.html'],
    ['match', 'Dashboards and reporting', /\b(dashboards?|reporting|kpis?|metrics)\b/, 'A team dashboard that tracked 93 tasks and 16 clients on 21 November.', 'ops-dashboard.html'],
    ['match', 'Testing, audits and documentation', /\b(qa|quality assurance|testing|audits?|auditing|documentation|document(ing)? processes|troubleshoot(ing)?|debug(ging)?)\b/, 'Every build tested on every path and handed over with a guide and a recording.', 'import-audit.html'],
    ['match', 'Lovable and no-code tools', /\b(lovable|no-?code|low-?code)\b/, 'I built the team operations dashboard in Lovable.', 'ops-dashboard.html'],
    ['match', 'Google Workspace', /\b(google workspace|g ?suite|google (drive|sheets|docs)|gmail)\b/, 'Drive folders linked to client records; Gmail replies matched to leads.'],
    ['match', 'Funnels, forms and landing pages', /\b(funnels?|landing pages?|opt-?in pages?|forms?)\b/, 'Funnels, forms and landing pages inside GoHighLevel.'],
    ['match', 'Marketing agencies', /\b(agency|agencies)\b/, 'I work inside marketing agencies\' accounts, with their clients.'],
    ['match', 'Remote, on your hours', /\b(remote|work from home|wfh|time ?zones?|est|edt|cst|cdt|pst|pdt|aest|aedt|us hours|australian hours|overlap)\b/, 'Remote from the Philippines, on US or Australian hours.'],
    ['match', 'IT support and ticket queues', /\b(help ?desk|service desk|it support|technical support|tech support|jira|tickets?|ticketing)\b/, 'Five years in enterprise IT support.'],
    // worth a call
    ['talk', 'Zapier or Make', /\b(zapier|make\.com|integromat)\b/, 'I build the same patterns in n8n and GoHighLevel. Tell me what the scenarios do.'],
    ['talk', 'Another CRM or email platform', /\b(hubspot|salesforce|pipedrive|zoho|keap|infusionsoft|activecampaign|klaviyo|mailchimp|close\.com)\b/, 'Not a platform I have built in. The pipeline and follow-up patterns carry over.'],
    ['talk', 'Another project tool', /\b(clickup|asana|monday\.com|notion|trello|basecamp)\b/, 'I run operations on my own board. Tell me how your team uses yours.'],
    ['talk', 'Payments and invoicing', /\b(stripe|invoices?|invoicing|payments?|quickbooks|xero)\b/, 'Payment reminders yes; tell me how far into billing the role goes.'],
    ['talk', 'Phone systems and voice AI', /\b(twilio|ivr|call tracking|call routing|voip|voice (ai|agents?|bots?)|vapi|retell)\b/, 'Not something I have shipped yet. Worth a call to see the scope.'],
    ['talk', 'Writing code', /\b(javascript|python|typescript|sql|coding|developer|scripts?|scripting)\b/, 'I write small scripts inside workflows, not full applications.'],
    ['talk', 'Client-facing calls', /\b(customer success|client success|account manage(r|ment)|client[- ]facing|customer support|client communication)\b/, 'I talk to clients as an operations manager. Tell me how much of the week is calls.'],
    ['talk', 'Social media and content', /\b(social media|content calendar|instagram|tiktok|linkedin posts?|posting schedule)\b/, 'I coordinate a video team\'s content and run my own Instagram. I don\'t manage ad budgets.'],
    ['talk', 'Writing copy', /\b(copywrit(ing|er)|email copy|ad copy|sales copy)\b/, 'I write the copy inside my builds. A copywriting role is a different job.'],
    // outside my work
    ['out', 'Paid ads', /\b(facebook ads|meta ads|google ads|ppc|paid (ads|media|social)|media buy(ing|er)?|ad spend|ads manager|roas)\b/, 'I don\'t run or tune ad spend. I build what happens after the click.'],
    ['out', 'SEO', /\b(seo|search engine optimi[sz]ation|backlinks?)\b/, 'Not my work.'],
    ['out', 'Graphic and brand design', /\b(graphic design(er)?|photoshop|illustrator|figma|brand(ing)? design|logo design)\b/, 'I don\'t do graphic or brand design.'],
    ['out', 'Video editing', /\b(video edit(ing|or)|premiere pro|after effects|final cut|capcut)\b/, 'I coordinate a video team. I don\'t edit.'],
    ['out', 'Sales calls and appointment setting', /\b(cold call(ing|s)?|appointment sett(er|ing)|setters?|closers?|closing deals|sdr|bdr|outbound sales|commission)\b/, 'I build the systems a sales team uses. I don\'t make the calls.'],
    ['out', 'Bookkeeping', /\b(bookkeep(ing|er)|accounting|payroll)\b/, 'Not my work.'],
    ['out', 'App development', /\b(react native|ios apps?|android apps?|mobile apps?|full[- ]stack|back-?end develop(er|ment)|front-?end develop(er|ment))\b/, 'I build in GoHighLevel, n8n and no-code tools, not custom apps.'],
    ['out', 'Working on site', /\b(on-?site|in[- ]office|relocat(e|ion)|hybrid)\b/, 'I work remotely from the Philippines.']
  ];

  document.querySelectorAll('[data-fit]').forEach(function (box) {
    var area = box.querySelector('textarea');
    var err = box.querySelector('.field__error');
    var status = box.querySelector('[data-fit-status]');
    var out = box.querySelector('[data-fit-out]');
    var run = box.querySelector('[data-fit-run]');

    function item(rule) {
      var li = document.createElement('li');
      var wrap = document.createElement('div');
      var b = document.createElement('b');
      b.textContent = rule[1];
      var note = document.createElement('span');
      note.textContent = rule[3] + ' ';
      if (rule[4]) {
        var a = document.createElement('a');
        a.href = rule[4];
        a.textContent = 'See the build';
        note.appendChild(a);
      }
      wrap.appendChild(b);
      wrap.appendChild(note);
      li.appendChild(wrap);
      return li;
    }

    run.addEventListener('click', function () {
      var text = (area.value || '').toLowerCase().replace(/\s+/g, ' ');
      if (text.trim().length < 40) {
        area.setAttribute('aria-invalid', 'true');
        err.hidden = false;
        status.textContent = '';
        out.hidden = true;
        area.focus();
        return;
      }
      area.removeAttribute('aria-invalid');
      err.hidden = true;

      var found = { match: [], talk: [], out: [] };
      RULES.forEach(function (r) { if (r[2].test(text)) found[r[0]].push(r); });
      ['match', 'talk', 'out'].forEach(function (k) {
        var group = box.querySelector('[data-fit-group="' + k + '"]');
        var ul = group.querySelector('ul');
        ul.textContent = '';
        found[k].forEach(function (r) { ul.appendChild(item(r)); });
        group.hidden = found[k].length === 0;
      });

      var m = found.match.length, t = found.talk.length, o = found.out.length;
      if (!m && !t && !o) {
        status.textContent = 'I could not find tools or tasks I know in this text. Book a call and tell me about the role.';
        out.hidden = true;
        return;
      }
      var parts = [];
      if (t) parts.push(t + ' ' + (t === 1 ? 'is' : 'are') + ' worth a call');
      if (o) parts.push(o + ' ' + (o === 1 ? 'is' : 'are') + ' outside it');
      if (m) {
        parts.unshift(m + ' ' + (m === 1 ? 'thing matches' : 'things match') + ' my work');
        status.textContent = 'From this post: ' + parts.join(', ') + '.';
      } else {
        status.textContent = 'Nothing in this post matches my work. Of what I found, ' + parts.join(' and ') + '.';
      }
      out.hidden = false;
    });
  });

  /* ------------------------------------------------------------ nav: the section in view */
  var links = [].slice.call(document.querySelectorAll('.nav__links > .nav__item > .nav__link[href^="#"]'));
  var byId = {};
  links.forEach(function (l) { byId[l.getAttribute('href').slice(1)] = l; });
  var targets = Object.keys(byId).map(function (id) { return document.getElementById(id); }).filter(Boolean);
  if ('IntersectionObserver' in window && targets.length) {
    var seen = {};
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { seen[e.target.id] = e.isIntersecting; });
      var current = null;
      targets.forEach(function (t) { if (seen[t.id]) current = current || t.id; });
      links.forEach(function (l) {
        if (current && byId[current] === l) l.setAttribute('aria-current', 'true');
        else l.removeAttribute('aria-current');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    targets.forEach(function (t) { io.observe(t); });
  }
})();
