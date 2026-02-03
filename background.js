// KLX Quick Ticket - Service Worker
// Gère les appels API GraphQL et l'authentification JWT

console.log('[KLX Background] Service worker started');

// URLs par défaut
const DEFAULT_INSTANCE = 'klx';

// Récupère la configuration de l'instance
async function getInstanceConfig() {
  const result = await chrome.storage.sync.get(['instanceName']);
  const instanceName = result.instanceName || DEFAULT_INSTANCE;

  return {
    graphqlEndpoint: `https://${instanceName}graph.keolux.fr/v1/graphql`,
    baseUrl: `https://${instanceName}.keolux.fr`,
    instanceName
  };
}

// Récupère le token JWT stocké
async function getStoredToken() {
  const result = await chrome.storage.local.get(['accessToken', 'refreshToken', 'tokenExpiry']);
  return result;
}

// Stocke les tokens JWT
async function storeTokens(accessToken, refreshToken) {
  // Décoder le token pour obtenir l'expiration
  let tokenExpiry = null;
  try {
    const payload = JSON.parse(atob(accessToken.split('.')[1]));
    tokenExpiry = payload.exp * 1000; // Convertir en millisecondes
  } catch (e) {
    // Si on ne peut pas décoder, on met une expiration de 1h par défaut
    tokenExpiry = Date.now() + 3600000;
  }

  await chrome.storage.local.set({
    accessToken,
    refreshToken,
    tokenExpiry
  });
}

// Supprime les tokens (logout)
async function clearTokens() {
  await chrome.storage.local.remove(['accessToken', 'refreshToken', 'tokenExpiry']);
}

// Vérifie si le token est expiré
function isTokenExpired(tokenExpiry) {
  if (!tokenExpiry) return true;
  // Considérer expiré 5 minutes avant l'expiration réelle
  return Date.now() > tokenExpiry - 300000;
}

// Rafraîchit le token d'accès
async function refreshAccessToken() {
  const config = await getInstanceConfig();
  const { refreshToken } = await getStoredToken();

  if (!refreshToken) {
    throw new Error('No refresh token available');
  }

  const mutation = `
    mutation RefreshToken($refreshToken: String!) {
      refreshToken(arg1: { refreshToken: $refreshToken }) {
        accessToken
        refreshToken
      }
    }
  `;

  try {
    const response = await fetch(config.graphqlEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: mutation,
        variables: { refreshToken }
      }),
    });

    const result = await response.json();

    if (result.errors) {
      throw new Error(result.errors[0].message);
    }

    if (result.data?.refreshToken) {
      await storeTokens(
        result.data.refreshToken.accessToken,
        result.data.refreshToken.refreshToken
      );
      return result.data.refreshToken.accessToken;
    }

    throw new Error('Failed to refresh token');
  } catch (error) {
    // Si le refresh échoue, on déconnecte l'utilisateur
    await clearTokens();
    throw error;
  }
}

// Exécute une requête GraphQL avec authentification
async function executeGraphQL(query, variables = {}, requireAuth = true) {
  const config = await getInstanceConfig();
  let { accessToken, tokenExpiry } = await getStoredToken();

  // Vérifier et rafraîchir le token si nécessaire
  if (requireAuth) {
    if (!accessToken) {
      throw new Error('NOT_AUTHENTICATED');
    }

    if (isTokenExpired(tokenExpiry)) {
      try {
        accessToken = await refreshAccessToken();
      } catch (error) {
        throw new Error('NOT_AUTHENTICATED');
      }
    }
  }

  const headers = {
    'Content-Type': 'application/json',
  };

  if (accessToken && requireAuth) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  try {
    const response = await fetch(config.graphqlEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ query, variables }),
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const result = await response.json();

    if (result.errors) {
      // Vérifier si c'est une erreur d'authentification
      const authError = result.errors.some(e =>
        e.message.includes('JWT') ||
        e.message.includes('token') ||
        e.message.includes('unauthorized') ||
        e.extensions?.code === 'invalid-jwt'
      );

      if (authError) {
        await clearTokens();
        throw new Error('NOT_AUTHENTICATED');
      }

      throw new Error(result.errors[0].message);
    }

    return result.data;
  } catch (error) {
    console.error('GraphQL Error:', error);
    throw error;
  }
}

// Écoute les messages du popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('[KLX Background] Received message:', request.action);
  handleMessage(request)
    .then(response => {
      console.log('[KLX Background] Sending response:', response);
      sendResponse(response);
    })
    .catch(error => {
      console.error('[KLX Background] Error:', error);
      sendResponse({ error: error.message });
    });
  return true; // Indique une réponse asynchrone
});

// Gestionnaire de messages
async function handleMessage(request) {
  switch (request.action) {
    case 'login':
      return handleLogin(request.data);

    case 'logout':
      return handleLogout();

    case 'checkAuth':
      return checkAuthStatus();

    case 'createTicket':
      return handleCreateTicket(request.data);

    case 'getMyTickets':
      return handleGetMyTickets();

    case 'openTicket':
      return handleOpenTicket(request.table, request.sysid);

    case 'getConfig':
      return getInstanceConfig();

    default:
      throw new Error('Unknown action');
  }
}

// Gère le login
async function handleLogin(data) {
  const { username, password } = data;
  const config = await getInstanceConfig();

  const mutation = `
    mutation Login($username: String!, $password: String!) {
      login(arg1: { password: $password, username: $username }) {
        accessToken
        refreshToken
      }
    }
  `;

  try {
    const response = await fetch(config.graphqlEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: mutation,
        variables: { username, password }
      }),
    });

    const result = await response.json();

    if (result.errors) {
      throw new Error(result.errors[0].message || 'Identifiants incorrects');
    }

    if (result.data?.login) {
      await storeTokens(
        result.data.login.accessToken,
        result.data.login.refreshToken
      );

      // Extraire les infos utilisateur du token
      const payload = JSON.parse(atob(result.data.login.accessToken.split('.')[1]));

      return {
        success: true,
        user: {
          id: payload['x-hasura-user-id'],
          roles: payload['x-hasura-allowed-roles']
        }
      };
    }

    throw new Error('Réponse de login invalide');
  } catch (error) {
    console.error('Login error:', error);
    throw error;
  }
}

// Gère le logout
async function handleLogout() {
  await clearTokens();
  return { success: true };
}

// Vérifie le statut d'authentification
async function checkAuthStatus() {
  const { accessToken, tokenExpiry } = await getStoredToken();
  const config = await getInstanceConfig();

  if (!accessToken) {
    return { authenticated: false, instanceName: config.instanceName };
  }

  // Vérifier si le token est expiré
  if (isTokenExpired(tokenExpiry)) {
    try {
      await refreshAccessToken();
    } catch (error) {
      return { authenticated: false, instanceName: config.instanceName };
    }
  }

  // Extraire les infos du token
  try {
    const payload = JSON.parse(atob(accessToken.split('.')[1]));
    return {
      authenticated: true,
      instanceName: config.instanceName,
      user: {
        id: payload['x-hasura-user-id'],
        roles: payload['x-hasura-allowed-roles']
      }
    };
  } catch (e) {
    return { authenticated: false, instanceName: config.instanceName };
  }
}

// Ouvre un ticket dans KLX
async function handleOpenTicket(table, sysid) {
  const config = await getInstanceConfig();
  const url = `${config.baseUrl}/${table}/${sysid}`;
  chrome.tabs.create({ url });
  return { success: true };
}

// Crée un nouveau ticket (incident ou demande)
async function handleCreateTicket(data) {
  const { type, short_description, description } = data;

  if (type === 'incident') {
    const mutation = `
      mutation CreateIncident($short_description: String!, $description: String) {
        insert_incidents_one(object: {
          short_description: $short_description
          description: $description
          state: "NEW"
          source: "chrome_extension"
          active: true
          systemklx: false
        }) {
          sysid
          number
        }
      }
    `;
    const result = await executeGraphQL(mutation, { short_description, description });
    return { success: true, ticket: result.insert_incidents_one };
  } else {
    const mutation = `
      mutation CreateRequest($short_description: String!, $description: String) {
        insert_request_one(object: {
          short_description: $short_description
          description: $description
          state: "NEW"
          source: "chrome_extension"
          active: true
          systemklx: false
        }) {
          sysid
          number
        }
      }
    `;
    const result = await executeGraphQL(mutation, { short_description, description });
    return { success: true, ticket: result.insert_request_one };
  }
}

// Récupère les tickets ouverts de l'utilisateur
async function handleGetMyTickets() {
  const query = `
    query MyOpenTickets {
      incidents(
        where: {state: {_nin: ["CLOSED", "RESOLVED"]}}
        order_by: {created: desc}
        limit: 10
      ) {
        sysid
        number
        short_description
        state
        priority
        created
      }
      request(
        where: {state: {_nin: ["CLOSED"]}}
        order_by: {created: desc}
        limit: 10
      ) {
        sysid
        number
        short_description
        state
        created
      }
    }
  `;

  const result = await executeGraphQL(query);
  return {
    incidents: result.incidents || [],
    requests: result.request || [],
  };
}
