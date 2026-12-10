-- Fiabilité de la saisie et vraie lecture des soldes.

-- ---------- Une saisie, une seule opération ----------

-- Le téléphone donne un identifiant à chaque saisie. Si le réseau coupe après
-- l'enregistrement et que l'on appuie de nouveau, la même opération est mise à
-- jour au lieu d'être créée une seconde fois.
alter table public.transactions add column cle_saisie uuid;
alter table public.transactions add constraint transactions_cle_saisie_unique unique (foyer_id, cle_saisie);

-- ---------- Le mois : solde de début, mouvements, solde de fin ----------

/**
 * Un portefeuille ne repart jamais à zéro : le solde de fin d'un mois est le
 * solde de début du suivant. opening + income - expense + other = closing, où
 * « other » regroupe les corrections de solde. L'épargne (saved) est un
 * virement : elle est montrée à part et ne change pas le total.
 */
create or replace function public.resume_mois(p_mois text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with b as (select * from public.bornes_mois(p_mois)),
  debut as (select coalesce(sum(s.balance), 0)::bigint as v from b, public.soldes(b.debut - 1) s),
  fin as (select coalesce(sum(s.balance), 0)::bigint as v from b, public.soldes(b.fin) s),
  m as (
    select coalesce(sum(t.amount) filter (where t.type = 'income' and c.technical_key is null), 0)::bigint as income,
           coalesce(sum(t.amount) filter (where t.type = 'expense' and c.technical_key is null), 0)::bigint as expense,
           coalesce(sum(case when w2.type = 'livret' then t.amount else -t.amount end)
                    filter (where t.type = 'transfer' and (w.type = 'livret') <> (w2.type = 'livret')), 0)::bigint as saved
    from b
    join public.transactions t on t.date between b.debut and b.fin
    left join public.categories c on c.id = t.category_id
    join public.wallets w on w.id = t.wallet_id
    left join public.wallets w2 on w2.id = t.to_wallet_id
  )
  select jsonb_build_object(
    'month', p_mois, 'opening', debut.v, 'income', m.income, 'expense', m.expense, 'result', m.income - m.expense,
    'saved', m.saved, 'other', fin.v - debut.v - m.income + m.expense, 'closing', fin.v)
  from debut, fin, m
$$;

/**
 * Ce que l'on peut vraiment dépenser : l'argent des portefeuilles courants,
 * moins les factures à venir d'ici la fin du mois, moins ce qui est déjà mis de
 * côté pour un projet sur ces mêmes portefeuilles. Les livrets n'y comptent pas.
 */
create or replace function public.disponible(p_aujourdhui date default current_date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with courant as (select coalesce(sum(s.balance), 0)::bigint as v from public.soldes() s where s.type <> 'livret'),
  reserve as (
    select coalesce(sum(greatest(p.saved, 0)), 0)::bigint as v
    from public.projets(p_aujourdhui) p join public.wallets w on w.id = p.wallet_id
    where w.type <> 'livret' and not w.archived),
  factures as (
    select coalesce(sum(e.amount), 0)::bigint as v
    from public.bornes_mois(to_char(p_aujourdhui, 'YYYY-MM')) b, public.echeances(p_aujourdhui, b.fin) e
    where e.type = 'expense')
  select jsonb_build_object('available', courant.v - reserve.v - factures.v, 'reserved', reserve.v)
  from courant, reserve, factures
$$;

/** L'écran d'accueil en un appel : reste à dépenser, répartition, échéances, alertes. */
create or replace function public.accueil(p_mois text, p_aujourdhui date default current_date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  b record;
  depuis date;
  revenus bigint;
  depenses bigint;
  a_venir_dep bigint := 0;
  a_venir_rev bigint := 0;
begin
  select * into b from public.bornes_mois(p_mois);
  select coalesce(sum(t.amount) filter (where t.type = 'income'), 0),
         coalesce(sum(t.amount) filter (where t.type = 'expense'), 0)
    into revenus, depenses
    from public.transactions t join public.categories c on c.id = t.category_id
    where c.technical_key is null and t.date between b.debut and b.fin;
  depuis := case when p_aujourdhui > b.fin then b.fin + 1 else p_aujourdhui end;
  if depuis <= b.fin then
    select coalesce(sum(e.amount) filter (where e.type = 'expense'), 0),
           coalesce(sum(e.amount) filter (where e.type = 'income'), 0)
      into a_venir_dep, a_venir_rev
      from public.echeances(depuis, b.fin) e;
  end if;

  return jsonb_build_object(
    'month', p_mois,
    'income', revenus,
    'expense', depenses,
    'upcomingExpense', a_venir_dep,
    'remaining', revenus + a_venir_rev - depenses - a_venir_dep,
    'byCategory', coalesce((
      select jsonb_agg(jsonb_build_object('categoryId', x.id, 'name', x.name, 'icon', x.icon, 'total', x.total) order by x.total desc)
      from (select p.id, p.name, p.icon, sum(t.amount)::bigint as total
            from public.transactions t
            join public.categories c on c.id = t.category_id
            join public.categories p on p.id = coalesce(c.parent_id, c.id)
            where t.type = 'expense' and c.technical_key is null and t.date between b.debut and b.fin
            group by p.id, p.name, p.icon) x), '[]'::jsonb),
    'upcoming', coalesce((
      select jsonb_agg(jsonb_build_object('recurrenceId', e.recurrence_id, 'label', e.label, 'amount', e.amount, 'date', e.date, 'type', e.type) order by e.date)
      from public.echeances(p_aujourdhui, p_aujourdhui + 7) e), '[]'::jsonb),
    'redBudgets', coalesce((
      select jsonb_agg(jsonb_build_object('categoryId', l.category_id, 'categoryName', l.category_name, 'icon', l.icon,
                                          'amount', l.amount, 'spent', l.spent, 'ratio', l.ratio, 'status', l.status))
      from public.lignes_budget(p_mois) l where l.status = 'red'), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'target', p.target, 'dueDate', p.due_date,
                                          'walletId', p.wallet_id, 'walletName', p.wallet_name, 'saved', p.saved,
                                          'remaining', p.remaining, 'ratio', p.ratio, 'monthlyNeeded', p.monthly_needed, 'done', p.done))
      from public.projets(p_aujourdhui) p where not p.done), '[]'::jsonb),
    'walletsTotal', coalesce((select sum(s.balance) from public.soldes() s), 0),
    'wallets', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'type', s.type, 'balance', s.balance) order by s.id)
      from public.soldes() s), '[]'::jsonb),
    'summary', public.resume_mois(p_mois)
  ) || public.disponible(p_aujourdhui);
end $$;

revoke all on function public.resume_mois(text), public.disponible(date) from public, anon;
grant execute on function public.resume_mois(text), public.disponible(date) to authenticated;
