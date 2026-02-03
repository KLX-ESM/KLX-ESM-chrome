// KLX Quick Ticket - Popup Script

document.addEventListener('DOMContentLoaded', async () => {
  console.log('[KLX] Popup loaded');
  try {
    await checkAuthAndConfig();
    initEventListeners();
  } catch (error) {
    console.error('[KLX] Init error:', error);
    showSection('setup-required');
  }
});

// ============ HELPER ============

// Wrapper pour envoyer des messages avec timeout
function sendMessage(message, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timeout'));
    }, timeout);

    chrome.runtime.sendMessage(message, (response) => {
      clearTimeout(timer);
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

// ============ INITIALIZATION ============

async function checkAuthAndConfig() {
  console.log('[KLX] Checking auth and config...');

  try {
    // Vérifier d'abord la configuration
    const config = await sendMessage({ action: 'getConfig' });
    console.log('[KLX] Config:', config);

    if (!config || !config.instanceName) {
      // Aucune instance configurée
      console.log('[KLX] No instance configured');
      showSection('setup-required');
      return;
    }

    // Vérifier l'authentification
    const authStatus = await sendMessage({ action: 'checkAuth' });
    console.log('[KLX] Auth status:', authStatus);

    document.getElementById('instance-name').textContent = authStatus.instanceName || config.instanceName;
    document.getElementById('instance-info').classList.remove('hidden');

    if (authStatus && authStatus.authenticated) {
      // Utilisateur connecté
      console.log('[KLX] User authenticated');
      showSection('main-content');
      document.getElementById('logout-btn').classList.remove('hidden');
      loadTickets();
    } else {
      // Non connecté, afficher le formulaire de login
      console.log('[KLX] User not authenticated');
      showSection('login-section');
    }
  } catch (error) {
    console.error('[KLX] Error checking auth:', error);
    // En cas d'erreur, afficher le setup
    showSection('setup-required');
  }
}

function showSection(sectionId) {
  console.log('[KLX] Showing section:', sectionId);
  const sections = ['setup-required', 'login-section', 'main-content'];
  sections.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.toggle('hidden', id !== sectionId);
    }
  });
}

function initEventListeners() {
  console.log('[KLX] Initializing event listeners');

  // Settings button
  document.getElementById('settings-btn').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // Setup button
  document.getElementById('setup-btn').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // Logout button
  document.getElementById('logout-btn').addEventListener('click', handleLogout);

  // Login form
  document.getElementById('login-form').addEventListener('submit', handleLogin);

  // Ticket form
  document.getElementById('ticket-form').addEventListener('submit', handleCreateTicket);

  // Tabs
  initTabs();
}

// ============ AUTH ============

async function handleLogin(e) {
  e.preventDefault();

  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;
  const loginBtn = document.getElementById('login-btn');
  const errorEl = document.getElementById('login-error');

  if (!username || !password) {
    showLoginError('Veuillez remplir tous les champs');
    return;
  }

  // Show loading
  loginBtn.disabled = true;
  loginBtn.querySelector('.btn-text').classList.add('hidden');
  loginBtn.querySelector('.btn-loading').classList.remove('hidden');
  errorEl.classList.add('hidden');

  try {
    const response = await sendMessage({
      action: 'login',
      data: { username, password }
    });

    console.log('[KLX] Login response:', response);

    if (response && response.error) {
      throw new Error(response.error);
    }

    if (response && response.success) {
      // Login réussi, afficher l'interface principale
      showSection('main-content');
      document.getElementById('logout-btn').classList.remove('hidden');
      loadTickets();

      // Reset form
      document.getElementById('login-form').reset();
    } else {
      throw new Error('Réponse invalide du serveur');
    }
  } catch (error) {
    console.error('[KLX] Login error:', error);
    showLoginError(error.message || 'Identifiants incorrects');
  } finally {
    loginBtn.disabled = false;
    loginBtn.querySelector('.btn-text').classList.remove('hidden');
    loginBtn.querySelector('.btn-loading').classList.add('hidden');
  }
}

function showLoginError(message) {
  const errorEl = document.getElementById('login-error');
  document.getElementById('login-error-text').textContent = message;
  errorEl.classList.remove('hidden');
}

async function handleLogout() {
  try {
    await sendMessage({ action: 'logout' });
    document.getElementById('logout-btn').classList.add('hidden');
    showSection('login-section');
  } catch (error) {
    console.error('[KLX] Logout error:', error);
  }
}

// ============ TABS ============

function initTabs() {
  const tabs = document.querySelectorAll('.tab');

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const tabId = tab.dataset.tab;

      // Update active tab
      tabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      // Update active content
      document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active');
      });
      document.getElementById(`${tabId}-tab`).classList.add('active');

      // Reload tickets when switching to list tab
      if (tabId === 'list') {
        loadTickets();
      }
    });
  });
}

// ============ CREATE TICKET ============

async function handleCreateTicket(e) {
  e.preventDefault();

  const type = document.getElementById('ticket-type').value;
  const shortDescription = document.getElementById('short-description').value.trim();
  const description = document.getElementById('description').value.trim();
  const submitBtn = document.getElementById('submit-btn');

  if (!shortDescription) {
    showError('Le titre est obligatoire');
    return;
  }

  // Show loading state
  submitBtn.disabled = true;
  submitBtn.querySelector('.btn-text').classList.add('hidden');
  submitBtn.querySelector('.btn-loading').classList.remove('hidden');
  hideMessages();

  try {
    const response = await sendMessage({
      action: 'createTicket',
      data: { type, short_description: shortDescription, description }
    });

    if (response && response.error) {
      if (response.error === 'NOT_AUTHENTICATED') {
        // Session expirée, retour au login
        showSection('login-section');
        document.getElementById('logout-btn').classList.add('hidden');
        return;
      }
      throw new Error(response.error);
    }

    // Show success
    showSuccess(response.ticket.number);

    // Reset form
    document.getElementById('ticket-form').reset();

    // Refresh ticket count
    loadTickets();

  } catch (error) {
    showError(error.message || 'Impossible de créer le ticket');
  } finally {
    submitBtn.disabled = false;
    submitBtn.querySelector('.btn-text').classList.remove('hidden');
    submitBtn.querySelector('.btn-loading').classList.add('hidden');
  }
}

function showSuccess(ticketNumber) {
  const successEl = document.getElementById('success-message');
  const errorEl = document.getElementById('error-message');
  const ticketNumEl = document.getElementById('created-ticket-number');

  ticketNumEl.textContent = ticketNumber;
  errorEl.classList.add('hidden');
  successEl.classList.remove('hidden');

  // Auto-hide after 5s
  setTimeout(() => {
    successEl.classList.add('hidden');
  }, 5000);
}

function showError(message) {
  const successEl = document.getElementById('success-message');
  const errorEl = document.getElementById('error-message');
  const errorTextEl = document.getElementById('error-text');

  errorTextEl.textContent = message;
  successEl.classList.add('hidden');
  errorEl.classList.remove('hidden');
}

function hideMessages() {
  document.getElementById('success-message').classList.add('hidden');
  document.getElementById('error-message').classList.add('hidden');
}

// ============ TICKET LIST ============

async function loadTickets() {
  const loadingEl = document.getElementById('tickets-loading');
  const errorEl = document.getElementById('tickets-error');
  const emptyEl = document.getElementById('tickets-empty');
  const containerEl = document.getElementById('tickets-container');
  const countBadge = document.getElementById('ticket-count');

  // Show loading
  loadingEl.classList.remove('hidden');
  errorEl.classList.add('hidden');
  emptyEl.classList.add('hidden');
  containerEl.classList.add('hidden');

  try {
    const response = await sendMessage({ action: 'getMyTickets' });

    if (response && response.error) {
      if (response.error === 'NOT_AUTHENTICATED') {
        // Session expirée, retour au login
        showSection('login-section');
        document.getElementById('logout-btn').classList.add('hidden');
        return;
      }
      throw new Error(response.error);
    }

    const { incidents = [], requests = [] } = response || {};
    const totalCount = incidents.length + requests.length;

    // Update badge
    if (totalCount > 0) {
      countBadge.textContent = totalCount;
      countBadge.classList.remove('hidden');
    } else {
      countBadge.classList.add('hidden');
    }

    // Hide loading
    loadingEl.classList.add('hidden');

    if (totalCount === 0) {
      emptyEl.classList.remove('hidden');
      return;
    }

    // Render incidents
    const incidentsSection = document.getElementById('incidents-section');
    const incidentsList = document.getElementById('incidents-list');

    if (incidents.length > 0) {
      incidentsList.innerHTML = incidents.map(ticket => createTicketItem(ticket, 'incidents')).join('');
      incidentsSection.classList.remove('hidden');
    } else {
      incidentsSection.classList.add('hidden');
    }

    // Render requests
    const requestsSection = document.getElementById('requests-section');
    const requestsList = document.getElementById('requests-list');

    if (requests.length > 0) {
      requestsList.innerHTML = requests.map(ticket => createTicketItem(ticket, 'request')).join('');
      requestsSection.classList.remove('hidden');
    } else {
      requestsSection.classList.add('hidden');
    }

    containerEl.classList.remove('hidden');

    // Add click handlers
    document.querySelectorAll('.ticket-item').forEach(item => {
      item.addEventListener('click', () => {
        const sysid = item.dataset.sysid;
        const table = item.dataset.table;
        sendMessage({ action: 'openTicket', sysid, table });
      });
    });

  } catch (error) {
    console.error('[KLX] Error loading tickets:', error);
    loadingEl.classList.add('hidden');
    errorEl.classList.remove('hidden');
    countBadge.classList.add('hidden');
  }
}

function createTicketItem(ticket, table) {
  const stateClass = (ticket.state || '').toLowerCase().replace(/\s+/g, '_');
  const stateLabel = formatState(ticket.state);

  return `
    <li class="ticket-item" data-sysid="${ticket.sysid}" data-table="${table}">
      <span class="ticket-number">${ticket.number || 'N/A'}</span>
      <span class="ticket-title">${escapeHtml(ticket.short_description || '')}</span>
      <span class="ticket-state ${stateClass}">${stateLabel}</span>
    </li>
  `;
}

function formatState(state) {
  const states = {
    'NEW': 'Nouveau',
    'OPEN': 'Ouvert',
    'IN_PROGRESS': 'En cours',
    'PENDING': 'En attente',
    'ON_HOLD': 'Suspendu',
    'AWAITING_INFO': 'Info requise',
    'APPROVED': 'Approuvé',
    'REJECTED': 'Rejeté'
  };
  return states[state] || state || '';
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text || '';
  return div.innerHTML;
}
