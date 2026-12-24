param vaultName string
@secure()
param values object

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = { name: vaultName }
@batchSize(1)
resource secret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = [for n in ['database-url', 'database-service-url', 'app-secret', 'agent-ca-key', 'agent-ca-cert', 'entra-client-secret', 'anthropic-api-key', 'nvd-api-key']: { parent: vault, name: n, properties: { value: empty(values[n]) ? 'not-set' : values[n] } }]
