-- 0089: Funktionen mit Sonderrechten (SECURITY DEFINER) sind ohne Login nicht mehr aufrufbar.
-- Grund: 0084/0085/0087 haben nur "from anon" entzogen – das Recht hing aber an PUBLIC und blieb damit bestehen.
-- Bewusst weiter offen (laufen über ein eigenes Token bzw. sind für die Öffentlichkeit gedacht):
--   get_contract_by_token, sign_contract (Vertrag unterschreiben), steps_* (Schritte-App), claude_seite_html_offen.

-- 1) Team-Funktionen: nur eingeloggt oder Dienst
revoke all on function public.video_belegen(uuid, uuid, text) from public, anon;
revoke all on function public.video_freigeben(uuid, uuid, text) from public, anon;
revoke all on function public.upload_melden(text, text, date, time, text[], text, boolean, text) from public, anon;
revoke all on function public.uploads_abgleich_fertig(text, date, date, text[]) from public, anon;
revoke all on function public.monate_aus_lexware(uuid) from public, anon;
grant execute on function public.video_belegen(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.video_freigeben(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.upload_melden(text, text, date, time, text[], text, boolean, text) to authenticated, service_role;
grant execute on function public.uploads_abgleich_fertig(text, date, date, text[]) to authenticated, service_role;
grant execute on function public.monate_aus_lexware(uuid) to authenticated, service_role;

-- 2) Trigger-Funktionen: niemand ruft sie direkt auf (Trigger laufen trotzdem)
revoke all on function public.invoices_monate_trigger() from public, anon, authenticated;
revoke all on function public.monatsplan_neu_trigger() from public, anon, authenticated;
revoke all on function public.wissen_verlauf_schreiben() from public, anon, authenticated;
