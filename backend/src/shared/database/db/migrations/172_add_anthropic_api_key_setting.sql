-- Migration 172: Add Anthropic API key setting.
-- Used by tasteSummaryService to generate personalized taste portrait
-- summaries via Claude Haiku 4.5 on the personalization profile page.
--
-- Stored in the settings table (category external_apis, is_sensitive=true)
-- following the project's convention for third-party API keys — admin can
-- rotate without redeploy via the Settings UI.

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES (
  'anthropic_api_key',
  '',
  'Anthropic API key for personalized taste profile summaries via Claude Haiku 4.5. Optional — when blank, the structured taste profile still renders but the AI prose summary is disabled. Get a key at https://console.anthropic.com/',
  'external_apis',
  true
)
ON CONFLICT (key) DO NOTHING;
