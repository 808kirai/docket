-- 0008: only an officer says who is on the Roll (G1).
--
-- 0006 let the server key (service_role) set an advocate's on_roll, practising_status and
-- verification_source. Those three are the result of a verification, and a verification result needs a
-- named officer action. The officer columns (verified_by_officer_id, verified_at) were already withheld
-- from the server, so it could mark someone "on the Roll" with nobody's name on it.
--
-- After this the server can still add and edit an unverified advocate (user_id, full_name, admission_no,
-- firm): on_roll stays null, practising_status stays 'unknown' and verification_source stays null until an
-- officer confirms a verification. An officer's own session keeps all of it (0006).
-- The seed writes these columns as the database owner, which this does not touch.

revoke insert (on_roll, practising_status, verification_source),
       update (on_roll, practising_status, verification_source)
  on public.advocates from service_role;
