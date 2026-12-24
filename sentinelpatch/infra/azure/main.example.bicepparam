// Copy to main.bicepparam (ignored by git) and fill in the names. Secrets come from your shell, never from this file.
using 'main.bicep'
param name = 'sentinel'
param registryName = 'yourregistry'
param image = 'yourregistry.azurecr.io/sentinelpatch-web:0.1.0'
param databaseOwnerPassword = readEnvironmentVariable('DB_OWNER_PASSWORD', '')
param databaseAppPassword = readEnvironmentVariable('DB_APP_PASSWORD', '')
param appSecret = readEnvironmentVariable('APP_SECRET', '')
param agentCaKey = readEnvironmentVariable('AGENT_CA_KEY', '')
param agentCaCert = readEnvironmentVariable('AGENT_CA_CERT', '')
