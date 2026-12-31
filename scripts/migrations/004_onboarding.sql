-- Keep the shared owner checkpoint on the same immutable revision as its settings.
-- A null checkpoint means no guided edit has been made, including on upgraded sites.
ALTER TABLE culina_config.configuration_audit
  ADD COLUMN onboarding_step text CHECK (onboarding_step IN ('theme','modules','complete'));
