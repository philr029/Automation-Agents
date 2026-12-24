// SentinelPatch on Azure: Container Apps, a private PostgreSQL server and Key Vault. See docs/DEPLOYMENT.md.
targetScope = 'resourceGroup'

@description('Short name used in resource names.')
@minLength(3)
@maxLength(12)
param name string = 'sentinel'
param location string = resourceGroup().location
@description('Image to run, such as myregistry.azurecr.io/sentinelpatch-web:1.0.0. Use a fixed tag or digest, never latest.')
param image string
@description('Existing Azure Container Registry in this resource group.')
param registryName string
@description('Public address, such as https://patch.example.com. Leave empty to use the address Azure gives the app.')
param appUrl string = ''
@description('Allows one-click demonstration sign-in with fictional data. Never use it with real customers.')
param demoMode bool = false
@allowed(['Disabled', 'ZoneRedundant'])
param databaseHighAvailability string = 'Disabled'
param databaseSku string = 'Standard_B2s'
@allowed(['Burstable', 'GeneralPurpose', 'MemoryOptimized'])
param databaseTier string = 'Burstable'
@minValue(1)
param minReplicas int = 1
param maxReplicas int = 4
param entraClientId string = ''

@secure()
@minLength(24)
param databaseOwnerPassword string
@secure()
@minLength(24)
param databaseAppPassword string
@secure()
@minLength(32)
param appSecret string
@secure()
param agentCaKey string
@secure()
param agentCaCert string
@secure()
param entraClientSecret string = ''
@secure()
param anthropicApiKey string = ''
@secure()
param nvdApiKey string = ''

var suffix = uniqueString(resourceGroup().id, name)
var databaseName = 'sentinelpatch'
var owner = 'sentinelpatch_owner'
var address = empty(appUrl) ? 'https://${name}-web.${environment.properties.defaultDomain}' : appUrl

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${name}-logs-${suffix}'
  location: location
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 90 }
}

resource network 'Microsoft.Network/virtualNetworks@2023-11-01' = {
  name: '${name}-network'
  location: location
  properties: {
    addressSpace: { addressPrefixes: ['10.40.0.0/16'] }
    subnets: [
      { name: 'apps', properties: { addressPrefix: '10.40.0.0/23', delegations: [{ name: 'apps', properties: { serviceName: 'Microsoft.App/environments' } }] } }
      { name: 'database', properties: { addressPrefix: '10.40.4.0/28', delegations: [{ name: 'database', properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' } }] } }
    ]
  }
  resource apps 'subnets' existing = { name: 'apps' }
  resource database 'subnets' existing = { name: 'database' }
}
resource dns 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: '${name}.private.postgres.database.azure.com'
  location: 'global'
}
resource dnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: dns
  name: 'network'
  location: 'global'
  properties: { registrationEnabled: false, virtualNetwork: { id: network.id } }
}

resource database 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: '${name}-db-${suffix}'
  location: location
  sku: { name: databaseSku, tier: databaseTier }
  properties: {
    version: '16'
    administratorLogin: owner
    administratorLoginPassword: databaseOwnerPassword
    storage: { storageSizeGB: 64, autoGrow: 'Enabled' }
    backup: { backupRetentionDays: 30, geoRedundantBackup: 'Disabled' }
    highAvailability: { mode: databaseHighAvailability }
    network: { delegatedSubnetResourceId: network::database.id, privateDnsZoneArmResourceId: dns.id, publicNetworkAccess: 'Disabled' }
  }
  dependsOn: [dnsLink]
  resource db 'databases' = { name: databaseName, properties: { charset: 'UTF8', collation: 'en_US.utf8' } }
}
resource databaseLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  scope: database
  name: 'logs'
  properties: { workspaceId: logs.id, logs: [{ categoryGroup: 'allLogs', enabled: true }] }
}

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${name}-identity'
  location: location
}
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = { name: registryName }
resource pull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: registry
  name: guid(registry.id, identity.id, 'pull')
  properties: { principalId: identity.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d') } // AcrPull
}
resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: '${name}-${take(suffix, 9)}'
  location: location
  properties: { tenantId: subscription().tenantId, sku: { family: 'A', name: 'standard' }, enableRbacAuthorization: true, enableSoftDelete: true, softDeleteRetentionInDays: 90, enablePurgeProtection: true }
}
resource readSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, identity.id, 'read')
  properties: { principalId: identity.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6') } // Key Vault Secrets User
}
resource vaultLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  scope: vault
  name: 'logs'
  properties: { workspaceId: logs.id, logs: [{ categoryGroup: 'audit', enabled: true }] }
}

module secrets 'secrets.bicep' = {
  name: 'secrets'
  params: {
    vaultName: vault.name
    values: {
      'database-url': 'postgres://sentinelpatch_app:${uriComponent(databaseAppPassword)}@${database.properties.fullyQualifiedDomainName}/${databaseName}?sslmode=require'
      'database-service-url': 'postgres://${owner}:${uriComponent(databaseOwnerPassword)}@${database.properties.fullyQualifiedDomainName}/${databaseName}?sslmode=require'
      'app-secret': appSecret
      'agent-ca-key': agentCaKey
      'agent-ca-cert': agentCaCert
      'entra-client-secret': entraClientSecret
      'anthropic-api-key': anthropicApiKey
      'nvd-api-key': nvdApiKey
    }
  }
}

var names = concat(['database-url', 'database-service-url', 'app-secret', 'agent-ca-key', 'agent-ca-cert'], empty(entraClientSecret) ? [] : ['entra-client-secret'], empty(anthropicApiKey) ? [] : ['anthropic-api-key'], empty(nvdApiKey) ? [] : ['nvd-api-key'])
var appSecrets = [for n in names: { name: n, keyVaultUrl: 'https://${vault.name}${az.environment().suffixes.keyvaultDns}/secrets/${n}', identity: identity.id }]
var env = concat(map(names, n => { name: toUpper(replace(n, '-', '_')), secretRef: n }), [
  { name: 'APP_URL', value: address }
  { name: 'DEMO_MODE', value: demoMode ? 'true' : 'false' }
  { name: 'ENTRA_CLIENT_ID', value: entraClientId }
])
var registries = [{ server: registry.properties.loginServer, identity: identity.id }]

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${name}-apps'
  location: location
  properties: {
    appLogsConfiguration: { destination: 'log-analytics', logAnalyticsConfiguration: { customerId: logs.properties.customerId, sharedKey: logs.listKeys().primarySharedKey } }
    vnetConfiguration: { infrastructureSubnetId: network::apps.id, internal: false }
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
  }
}
resource web 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${name}-web'
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${identity.id}': {} } }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Multiple' // the previous version stays ready, so a rollback is one command
      maxInactiveRevisions: 5
      ingress: { external: true, targetPort: 3000, transport: 'auto', allowInsecure: false, traffic: [{ latestRevision: true, weight: 100 }] }
      registries: registries
      secrets: appSecrets
    }
    template: {
      containers: [
        {
          name: 'web'
          image: image
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: env
          probes: [
            { type: 'Startup', httpGet: { path: '/api/health', port: 3000 }, periodSeconds: 5, failureThreshold: 24 }
            { type: 'Readiness', httpGet: { path: '/api/health', port: 3000 }, periodSeconds: 10 }
            { type: 'Liveness', tcpSocket: { port: 3000 }, periodSeconds: 30 }
          ]
        }
      ]
      scale: { minReplicas: minReplicas, maxReplicas: maxReplicas, rules: [{ name: 'requests', http: { metadata: { concurrentRequests: '60' } } }] }
    }
  }
  dependsOn: [pull, readSecrets, secrets]
}
var jobs = [
  { name: 'migrate', trigger: 'Manual', command: ['node', 'scripts/migrate.mjs'], timeout: 600 }
  { name: 'jobs', trigger: 'Schedule', command: ['node', 'scripts/jobs.mjs'], timeout: 3000 } // advisory feeds, matching, daily posture and data retention
]
resource job 'Microsoft.App/jobs@2024-03-01' = [
  for j in jobs: {
    name: '${name}-${j.name}'
    location: location
    identity: { type: 'UserAssigned', userAssignedIdentities: { '${identity.id}': {} } }
    properties: {
      environmentId: environment.id
      workloadProfileName: 'Consumption'
      configuration: {
        triggerType: j.trigger
        replicaTimeout: j.timeout
        replicaRetryLimit: 1
        manualTriggerConfig: j.trigger == 'Manual' ? { parallelism: 1, replicaCompletionCount: 1 } : null
        scheduleTriggerConfig: j.trigger == 'Schedule' ? { cronExpression: '17 */4 * * *', parallelism: 1, replicaCompletionCount: 1 } : null
        registries: registries
        secrets: appSecrets
      }
      template: { containers: [{ name: j.name, image: image, command: j.command, resources: { cpu: json('0.5'), memory: '1Gi' }, env: env }] }
    }
    dependsOn: [pull, readSecrets, secrets]
  }
]

output address string = address
output migrateJob string = job[0].name
output webApp string = web.name
output databaseServer string = database.name
output entraRedirect string = '${address}/api/auth/entra/callback'
