-- 0090: Die "Ideen"-Seite (claude_seite_html_offen) gibt es nur noch mit Login. Fassie braucht sie nicht ohne Login (06.12.2026).
revoke all on function public.claude_seite_html_offen(text) from public, anon;
grant execute on function public.claude_seite_html_offen(text) to authenticated, service_role;
