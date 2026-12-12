-- The host ledger is append-only, like the admin audit log: corrections are new entries.
CREATE OR REPLACE FUNCTION host_ledger_entries_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'host_ledger_entries is append-only' USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER host_ledger_entries_no_update_or_delete
  BEFORE UPDATE OR DELETE ON host_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION host_ledger_entries_append_only();
