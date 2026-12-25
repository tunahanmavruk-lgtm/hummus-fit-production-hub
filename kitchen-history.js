(() => {
  'use strict';

  const section = document.getElementById('view-kitchen-history');
  if (!section) return;

  const control = field => section.querySelector(`[data-history="${field}"]`);
  const endpoint = 'https://web-production-524d8.up.railway.app/api/kitchen-station-days';
  const dateFormat = new Intl.DateTimeFormat('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  });
  const labels = { done: 'Done', 'not-started': 'Not started', 'in-progress': 'In progress or partly done', unknown: 'Status unavailable' };
  let days = [];
  let stations = [];
  let latestRequest;

  function element(tag, value, className) {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function badge(status) {
    const node = element('span', labels[status] || labels.unknown, 'history-status');
    node.dataset.status = status;
    return node;
  }

  function render() {
    const chosen = control('station').value;
    const query = control('search').value.trim().toLowerCase();
    const results = control('results');
    results.replaceChildren();
    for (const station of stations) {
      if (chosen && station.name !== chosen) continue;
      const meals = station.meals.filter(meal =>
        [meal.name, ...meal.duties.map(duty => duty.name)].some(name => name.toLowerCase().includes(query)));
      if (!meals.length) continue;
      const panel = element('section', null, 'history-station');
      const done = meals.filter(meal => meal.status === 'done').length;
      panel.append(element('h3', station.name), element('p', `${done} of ${meals.length} meals with all station duties marked done`));
      const list = element('div', null, 'history-meals');
      for (const meal of meals) {
        const card = element('article', null, 'history-meal');
        const heading = element('div', null, 'history-meal-heading');
        heading.append(element('h4', meal.name), badge(meal.status));
        if (meal.batches) heading.append(element('small', `${meal.batches} planned meal batches`));
        card.append(heading);
        const duties = element('ul');
        for (const duty of meal.duties) {
          const line = element('li');
          const detail = [duty.started && `Started ${duty.started}`, duty.completed && `Completed ${duty.completed}`].filter(Boolean);
          line.append(element('span', duty.name), badge(duty.status));
          if (detail.length) line.append(element('small', detail.join(' · ') + ' ET'));
          duties.append(line);
        }
        card.append(duties);
        list.append(card);
      }
      panel.append(list);
      results.append(panel);
    }
    control('notice').textContent = results.childElementCount ? '' : 'No station duties match this view.';
  }

  async function loadDay() {
    const day = days.find(day => day.date === control('dates').value);
    if (!day) return;
    latestRequest?.abort();
    const request = new AbortController();
    latestRequest = request;
    control('retry').hidden = true;
    control('notice').textContent = 'Loading station duties…';
    control('results').replaceChildren();
    control('station').disabled = true;
    control('search').disabled = true;
    control('open').hidden = true;
    try {
      const response = await fetch(endpoint + '?date=' + encodeURIComponent(day.date), { cache: 'no-store', signal: request.signal });
      if (!response.ok) throw new Error('Station lookup failed');
      const payload = await response.json();
      if (latestRequest !== request) return;
      stations = payload.stations;
      control('station').replaceChildren(new Option('All stations', ''), ...stations.map(station => new Option(station.name, station.name)));
      control('station').disabled = false;
      control('search').disabled = false;
      control('open').href = day.url;
      control('open').hidden = false;
      render();
    } catch {
      if (latestRequest !== request) return;
      control('notice').textContent = 'Station duties could not be loaded.';
      control('retry').hidden = false;
    }
  }

  let loadingDates = false;
  async function loadDates() {
    if (loadingDates || days.length) return;
    loadingDates = true;
    control('retry').hidden = true;
    control('notice').textContent = 'Loading archived cook dates…';
    try {
      const response = await fetch(endpoint, { cache: 'no-store' });
      if (!response.ok) throw new Error('Archive lookup failed');
      ({ days } = await response.json());
      if (!days.length) {
        control('dates').replaceChildren(new Option('No cook days archived', ''));
        control('notice').textContent = 'No kitchen station records have been archived yet.';
        return;
      }
      control('dates').replaceChildren(...days.map(({ date }) => new Option(dateFormat.format(new Date(date + 'T12:00:00Z')), date)));
      control('dates').disabled = false;
      await loadDay();
    } catch {
      control('notice').textContent = 'Cook dates could not be loaded.';
      control('retry').hidden = false;
    } finally {
      loadingDates = false;
    }
  }

  control('dates').addEventListener('change', loadDay);
  control('station').addEventListener('change', render);
  control('search').addEventListener('input', render);
  control('retry').addEventListener('click', () => days.length ? loadDay() : loadDates());
  section.addEventListener('open-history', loadDates);
  if (section.classList.contains('active')) loadDates();
})();
