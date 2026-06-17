-- N1 (Erweiterung): abgestufte Rollen über owner/member hinaus (Dozenten-Wunsch).
-- member   = vollwertiger Mitarbeiter (Modell editieren + Feedback)
-- reviewer = nur Feedback (Kommentare/Reviews), KEIN Modell-Edit
-- viewer   = nur lesen
-- Bestehende Zeilen (nur 'owner'/'member' aus Migration 014) erfüllen den Check.
ALTER TABLE session_members
  ADD CONSTRAINT session_members_role_chk
  CHECK (role IN ('owner', 'member', 'reviewer', 'viewer'));
