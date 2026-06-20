-- Rollen-Redesign: reviewer → commentator, viewer → spectator.
-- commentator = kommentieren + geteilten Stand mit Kommentaren sehen (kein Edit, keine Peer-Review).
-- spectator   = nur Modell sehen, ohne Kommentare.
-- CHECK-Constraint neu setzen und Bestandsdaten umbenennen.
ALTER TABLE session_members DROP CONSTRAINT IF EXISTS session_members_role_chk;

UPDATE session_members SET role = 'commentator' WHERE role = 'reviewer';
UPDATE session_members SET role = 'spectator'   WHERE role = 'viewer';

ALTER TABLE session_members ADD CONSTRAINT session_members_role_chk
    CHECK (role IN ('owner', 'member', 'commentator', 'spectator'));
