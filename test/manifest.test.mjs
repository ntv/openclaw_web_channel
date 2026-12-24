import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'openclaw.plugin.json'), 'utf8'));

test('package declares OpenClaw compatibility and a build version', () => {
  assert.equal(pkg.openclaw.compat?.pluginApi, '>=2026.12.0');
  assert.equal(pkg.openclaw.build?.openclawVersion, '2026.12.0');
  assert.ok(Array.isArray(pkg.openclaw.extensions) && pkg.openclaw.extensions.length > 0);
  for (const rel of pkg.openclaw.extensions) {
    assert.ok(fs.existsSync(path.join(root, rel)), `${rel} must exist`);
  }
});

test('every file shipped by npm exists', () => {
  for (const rel of pkg.files) {
    assert.ok(fs.existsSync(path.join(root, rel)), `files entry missing: ${rel}`);
  }
});

test('manifest declares exactly one category and the aichat channel', () => {
  assert.equal(manifest.id, 'aichat');
  assert.deepEqual(manifest.categories, ['channels']);
  assert.ok(manifest.channels.includes('aichat'));
  assert.equal(manifest.channelConfigs?.aichat?.schema?.properties?.baseUrl?.type, 'string');
  assert.equal(manifest.channelConfigs?.aichat?.schema?.properties?.accounts?.type, 'object');
  assert.equal(manifest.channelConfigs?.aichat?.schema?.properties?.accounts?.additionalProperties?.properties?.apiKey?.type, 'string');
  assert.equal(manifest.channelConfigs?.aichat?.schema?.properties?.allowCommands?.type, 'boolean');
});

// Top-level PluginManifest fields in OpenClaw 2026.12.19. ClawHub's inspector
// compares the manifest with the target OpenClaw release and warns about fields
// that are not in this set (homepage, for example, was added after 0.2.3).
const OPENCLAW_MANIFEST_FIELDS = new Set([
  'id', 'configSchema', 'categories', 'backupResources', 'requiresPlugins',
  'enabledByDefault', 'enabledByDefaultOnPlatforms', 'generationOverlap',
  'legacyPluginIds', 'autoEnableWhenConfiguredProviders', 'kind', 'memoryBackends',
  'contextEngineIds', 'reload', 'channels', 'channelAccountKeyPolicies', 'providers',
  'providerNames', 'managesOwnAvailability', 'providerCatalogEntry',
  'capabilityCatalogEntry', 'modelSupport', 'modelCatalog', 'modelPricing',
  'modelIdNormalization', 'providerEndpoints', 'providerRequest',
  'secretProviderIntegrations', 'cliBackends', 'syntheticAuthRefs',
  'nonSecretAuthMarkers', 'commandAliases', 'cliCommands', 'providerUsageAuthEnvVars',
  'providerAuthAliases', 'providerAuthChoices', 'activation', 'setup', 'doctorContract',
  'doctorHealthChecks', 'sessionRouteStateOwners', 'qaRunners', 'dashboard', 'controlUi',
  'uiCapabilities', 'themes', 'mcpServers', 'skills', 'agentSkillsDir', 'name',
  'description', 'recommendedPrompts', 'catalog', 'version', 'uiHints', 'configGroups',
  'contracts', 'decisionModels', 'transcriptSources', 'recipes',
  'mediaUnderstandingProviderMetadata', 'imageGenerationProviderMetadata',
  'videoGenerationProviderMetadata', 'musicGenerationProviderMetadata', 'toolMetadata',
  'configContracts', 'channelConfigs',
]);

test('manifest uses only top-level fields supported by OpenClaw 2026.12.19', () => {
  const unknown = Object.keys(manifest).filter((key) => !OPENCLAW_MANIFEST_FIELDS.has(key));
  assert.deepEqual(unknown, []);
});

test('the bundled catalog icon is a small PNG', () => {
  const icon = fs.readFileSync(path.join(root, 'assets/icon.png'));
  assert.deepEqual([...icon.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(icon.length <= 512 * 1024);
});

test('package identity is set for ClawHub publishing', () => {
  assert.match(pkg.name, /^@[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/);
  assert.equal(pkg.license, 'MIT');
  assert.ok(pkg.repository?.url?.includes('github.com/ntv/openclaw_web_channel'));
});
