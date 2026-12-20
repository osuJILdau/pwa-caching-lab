const byId = id => document.getElementById(id);
const refresh = byId('refresh');
const install = byId('install');
const dialog = document.querySelector('dialog');
let deferredPrompt;
let noticeTimer;

function notify(message) {
  clearTimeout(noticeTimer);
  byId('notice').textContent = message;
  noticeTimer = setTimeout(() => { byId('notice').textContent = ''; }, 2300);
}

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferredPrompt = event;
  install.hidden = false;
});

install.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  install.hidden = true;
  try {
    const choice = deferredPrompt.prompt();
    deferredPrompt = null;
    await choice;
  } catch {
    notify('Откройте установку через меню браузера.');
  }
});

window.addEventListener('appinstalled', () => {
  install.hidden = true;
  deferredPrompt = null;
  notify('Приложение установлено');
});

function showNetwork(serverReachable = true) {
  const online = navigator.onLine && serverReachable;
  byId('network').textContent = online ? 'В сети' : 'Вы офлайн';
  byId('network').classList.toggle('offline', !online);
}

showNetwork();
window.addEventListener('online', () => showNetwork());
window.addEventListener('offline', () => showNetwork(false));

async function startWorker() {
  const status = byId('worker');
  if (!('serviceWorker' in navigator)) {
    status.textContent = 'Service Worker недоступен';
    return;
  }
  const sw = navigator.serviceWorker;
  function showStatus() {
    status.textContent = sw.controller ? 'Service Worker активен' : 'Ожидание активации';
  }
  sw.addEventListener('controllerchange', showStatus);
  try {
    await sw.register('/sw.js');
    showStatus();
    // При первом посещении API должен пройти через новый обработчик.
    if (!sw.controller) {
      await new Promise(resolve => {
        sw.addEventListener('controllerchange', resolve, { once: true });
        setTimeout(resolve, 4000);
      });
    }
  } catch (error) {
    status.textContent = 'Ошибка регистрации Service Worker';
    console.error(error);
  }
}

function newsArticle(item) {
  const card = byId('news-template').content.firstElementChild.cloneNode(true);
  card.querySelector('.tag').textContent = item.category;
  card.querySelector('p').textContent = item.summary;
  const button = card.querySelector('button');
  button.textContent = item.title;
  button.addEventListener('click', () => {
    dialog.querySelector('.tag').textContent = item.category;
    byId('article-title').textContent = item.title;
    byId('article-text').textContent = item.text;
    dialog.showModal();
  });
  return card;
}

function tipEntry(item) {
  const card = byId('tip-template').content.firstElementChild.cloneNode(true);
  card.querySelector('h3').textContent = item.title;
  card.querySelector('p').textContent = item.note;
  const code = card.querySelector('code');
  const parts = item.code.split('.');
  parts.forEach((part, i) => {
    if (i) code.append('.', document.createElement('wbr'));
    code.append(part);
  });
  const copy = card.querySelector('button');
  copy.setAttribute('aria-label', 'Скопировать команду «' + item.title + '»');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(item.code);
      notify('Команда скопирована');
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(code);
      notify('Команда выделена. Скопируйте её вручную.');
    }
  });
  return card;
}

const clock = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3
});

async function loadList(name, render) {
  const list = byId(name);
  const info = byId(name + '-info');
  const start = performance.now();

  try {
    const response = await fetch('/api/' + name);
    const cached = response.headers.get('X-Data-Source') === 'cache';
    // У новостей кэш используется только при сетевом сбое. У шпаргалок это норма.
    if (name === 'news') showNetwork(!cached && response.status !== 503);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    const ms = Math.round(performance.now() - start);
    const timestamp = data.serverTime || data.updatedAt;
    const source = document.createElement('span');
    source.textContent = cached ? 'Кэш' : 'Сеть';
    source.className = cached ? 'cache' : 'live';
    const time = document.createElement('time');
    time.dateTime = timestamp;
    time.title = 'Время данных на сервере · ' + timestamp;
    time.textContent = clock.format(new Date(timestamp));
    info.replaceChildren('Данные на ', time, ' · ', source, ' · ', ms + ' мс');
    list.replaceChildren(...data.items.map(render));
    byId(name + '-count').textContent = data.items.length;
  } catch (error) {
    info.textContent = !byId('network').classList.contains('offline')
      ? 'Не удалось обновить данные. ' + error.message
      : 'Нет сохранённой копии. Подключитесь к сети.';
  }
}

async function update() {
  refresh.disabled = true;
  try {
    await Promise.all([loadList('news', newsArticle), loadList('tips', tipEntry)]);
  } finally {
    refresh.disabled = false;
  }
}

refresh.addEventListener('click', update);
window.addEventListener('load', async () => {
  await startWorker();
  await update();
});
