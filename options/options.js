// KLX Options Script

document.addEventListener('DOMContentLoaded', () => {
  loadConfig();
  initForm();
});

async function loadConfig() {
  const result = await chrome.storage.sync.get(['instanceName']);
  if (result.instanceName) {
    document.getElementById('instance-url').value = result.instanceName;
  }
}

function initForm() {
  const form = document.getElementById('options-form');
  const successEl = document.getElementById('success-message');
  const errorEl = document.getElementById('error-message');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const instanceName = document.getElementById('instance-url').value.trim().toLowerCase();

    // Validation: alphanumeric and hyphens only
    if (!/^[a-z0-9-]+$/.test(instanceName)) {
      errorEl.textContent = '✗ Nom invalide (lettres, chiffres et tirets uniquement)';
      errorEl.classList.remove('hidden');
      successEl.classList.add('hidden');
      return;
    }

    try {
      await chrome.storage.sync.set({ instanceName });

      successEl.classList.remove('hidden');
      errorEl.classList.add('hidden');

      setTimeout(() => {
        successEl.classList.add('hidden');
      }, 3000);

    } catch (error) {
      errorEl.textContent = '✗ Erreur lors de l\'enregistrement';
      errorEl.classList.remove('hidden');
      successEl.classList.add('hidden');
    }
  });
}
