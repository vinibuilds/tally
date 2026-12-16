-- Two more record kinds: `note` (the one-line day note Claude writes) and `claude` (what each Claude write
-- did, with the values it overwrote, so the app can undo a batch). They sync like every other record.
alter table focus.records drop constraint if exists records_kind_check;
alter table focus.records
  add constraint records_kind_check
  check (kind in ('task', 'completion', 'settings', 'picture', 'note', 'claude'));
