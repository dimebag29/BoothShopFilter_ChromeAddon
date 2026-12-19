(() => {
  'use strict';

  const STORAGE_KEY = 'hiddenShops';
  const countElement = document.getElementById('shop-count');
  const listElement = document.getElementById('shop-list');
  const emptyElement = document.getElementById('empty-message');
  const fileInput = document.getElementById('import-file');
  const importButton = document.getElementById('import-button');
  const exportButton = document.getElementById('export-button');
  const statusElement = document.getElementById('status');
  let selectedFile = null;

  function normalizeShopUrl(value) {
    try {
      const url = new URL(String(value).trim());
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      if (!host.endsWith('.booth.pm') || host === 'booth.pm' || host === 'manage.booth.pm') return null;
      return `https://${host}/`;
    } catch (_) {
      return null;
    }
  }

  function setStatus(message, isError = false) {
    statusElement.textContent = message;
    statusElement.classList.toggle('error', isError);
  }

  function getShops() {
    return new Promise((resolve) => {
      chrome.storage.local.get({ [STORAGE_KEY]: [] }, (data) => {
        const shops = Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
        resolve([...new Set(shops.map(normalizeShopUrl).filter(Boolean))]);
      });
    });
  }

  function saveShops(shops) {
    return new Promise((resolve) => chrome.storage.local.set({ [STORAGE_KEY]: [...new Set(shops)] }, resolve));
  }

  async function render() {
    const shops = await getShops();
    countElement.textContent = String(shops.length);
    listElement.replaceChildren();
    emptyElement.hidden = shops.length !== 0;

    for (const shopUrl of shops) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = shopUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = new URL(shopUrl).hostname;
      link.title = shopUrl;

      const removeButton = document.createElement('button');
      removeButton.type = 'button';
      removeButton.className = 'remove-button';
      removeButton.textContent = '解除';
      removeButton.title = 'このショップの非表示を解除';
      removeButton.addEventListener('click', async () => {
        await saveShops(shops.filter((url) => url !== shopUrl));
        setStatus('非表示設定を解除しました。');
        await render();
      });

      item.append(link, removeButton);
      listElement.append(item);
    }
  }

  exportButton.addEventListener('click', async () => {
    const shops = await getShops();
    const text = shops.join('\n') + (shops.length ? '\n' : '');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'booth-hidden-shops.txt';
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`${shops.length}件のショップURLを書き出しました。`);
  });

  fileInput.addEventListener('change', () => {
    selectedFile = fileInput.files?.[0] || null;
    importButton.disabled = !selectedFile;
    setStatus(selectedFile ? `選択中: ${selectedFile.name}` : '');
  });

  importButton.addEventListener('click', async () => {
    if (!selectedFile) return;
    try {
      const content = await selectedFile.text();
      const imported = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map(normalizeShopUrl).filter(Boolean);
      const current = await getShops();
      const merged = [...new Set([...current, ...imported])];
      await saveShops(merged);
      const added = merged.length - current.length;
      setStatus(`${added}件を追加しました（有効なURL: ${imported.length}件）。`);
      fileInput.value = '';
      selectedFile = null;
      importButton.disabled = true;
      await render();
    } catch (error) {
      setStatus(`読み込みに失敗しました: ${error.message}`, true);
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes[STORAGE_KEY]) render();
  });

  render();
})();
