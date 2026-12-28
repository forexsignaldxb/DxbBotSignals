-- Register the corrected baseline-v0.2 ruleset independently from legacy v0.1 reports.
insert into public.strategy_validation_controls (strategy_version)
values ('baseline-v0.2')
on conflict (strategy_version) do nothing;
