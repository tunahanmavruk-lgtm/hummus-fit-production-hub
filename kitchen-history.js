(() => {
  'use strict';

  const section = document.getElementById('view-kitchen-history');
  if (!section) return;

  const dates = section.querySelector('[data-history="dates"]');
  const link = section.querySelector('[data-history="open"]');
  const notice = section.querySelector('[data-history="notice"]');
  const retry = section.querySelector('[data-history="retry"]');
  const dateFormat = new Intl.DateTimeFormat('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  });
  let loaded = false;
  let loading = false;
  let days = [];

  function updateLink() {
    const day = days.find(entry => entry.date === dates.value);
    link.hidden = !day;
    if (day) link.href = day.url;
    else link.removeAttribute('href');
  }

  async function load() {
    if (loading || loaded) return;
    loading = true;
    retry.hidden = true;
    notice.textContent = 'Loading archived cook days…';
    try {
      const response = await fetch('https://web-production-524d8.up.railway.app/api/kitchen-station-days', {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Archive lookup failed');
      ({ days } = await response.json());
      if (!days.length) {
        dates.replaceChildren(new Option('No cook days archived', ''));
        notice.textContent = 'No kitchen station records have been archived yet.';
      } else {
        dates.replaceChildren(...days.map(({ date }) => new Option(
          dateFormat.format(new Date(date + 'T12:00:00Z')), date,
        )));
        dates.disabled = false;
        notice.textContent = '';
      }
      updateLink();
      loaded = true;
    } catch {
      dates.replaceChildren(new Option('Archive unavailable', ''));
      notice.textContent = 'Kitchen station records could not be loaded.';
      retry.hidden = false;
    } finally {
      loading = false;
    }
  }

  dates.addEventListener('change', updateLink);
  retry.addEventListener('click', load);
  section.addEventListener('open-history', load);
  if (section.classList.contains('active')) load();
})();
