-- 148: data for the redesigned proposal page (Jonathan, Dec 30 2026).
-- 1) get_public_proposal() is re-created EXACTLY as in 134 plus three keys: sent_at (for "Valid through"),
--    sales_rep (assigned rep's name/phone/email for "Questions?") and reviews (the 2 active email reviews,
--    since anon can't read proposal_reviews). Additive only; grants are kept by CREATE OR REPLACE.
-- 2) Text fixes from Jonathan's design notes: warranty "Steele" -> "Steel", split the two
--    "Pergola/Pavilion" rows, and the catalog "materials itemizes separately" typo. Already-sent
--    proposals keep their own saved line-item text.
-- Safe to re-run.

CREATE OR REPLACE FUNCTION public.get_public_proposal(p_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', e.id,
    'client_id', e.client_id,
    'title', e.title,
    'description', e.description,
    'status', e.status,
    'subtotal', e.subtotal,
    'discount_amount', e.discount_amount,
    'bad_amount', e.bad_amount,
    'pm_labor_amount', e.pm_amt,
    'stripe_fee_amount',
      CASE WHEN COALESCE(e.stripe_fee_enabled, false)
        THEN round(((COALESCE(e.subtotal, 0) + COALESCE(e.bad_amount, 0) + e.pm_amt
                     + COALESCE(e.tax_amount, 0) - COALESCE(e.discount_amount, 0)) * 0.029 + 0.30)::numeric, 2)
        ELSE 0
      END,
    'tax_amount', e.tax_amount,
    'category_notes', e.category_notes,
    'sent_at', e.sent_at,
    'sales_rep', (
      SELECT jsonb_build_object('first_name', p.first_name, 'last_name', p.last_name, 'phone', p.phone, 'email', p.email)
      FROM public.clients c2 JOIN public.profiles p ON p.id = c2.sales_rep_id
      WHERE c2.id = e.client_id AND COALESCE(p.is_active, true)
    ),
    'reviews', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('reviewer_name', r.reviewer_name, 'rating', r.rating, 'review_text', r.review_text) ORDER BY r.sort_order)
      FROM (SELECT * FROM public.proposal_reviews WHERE is_active AND show_in_email ORDER BY sort_order LIMIT 2) r
    ), '[]'::jsonb),
    'client', (
      SELECT jsonb_build_object(
        'id', c.id,
        'first_name', c.first_name,
        'last_name', c.last_name,
        'address', c.address,
        'city', c.city,
        'state', c.state,
        'phone', c.phone,
        'email', c.email
      )
      FROM public.clients c WHERE c.id = e.client_id
    ),
    'line_items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', li.id,
        'category', li.category,
        'product_name', li.product_name,
        'name', li.name,
        'description', li.description,
        'client_note', li.client_note,
        'quantity', li.quantity,
        'unit', li.unit,
        'show_qty', COALESCE(li.show_qty, false),
        'client_price', li.client_price,
        'price_per_unit', li.price_per_unit,
        'total_price', li.total_price
      ) ORDER BY
        CASE
          WHEN e.status NOT IN ('accepted', 'declined', 'voided', 'sold')
            OR (e.wizard_inputs ->> '_manualItemOrder') = 'true'
          THEN li.sort_order
        END,
        li.created_at,
        li.id)
      FROM public.estimate_line_items li
      WHERE li.estimate_id = e.id
    ), '[]'::jsonb)
  )
  FROM (
    SELECT est.*,
      round((
        COALESCE((SELECT SUM(pm.hours * pm.hourly_rate)
                  FROM public.estimate_pm_labor_items pm WHERE pm.estimate_id = est.id), 0)
        * (1 + COALESCE(
              NULLIF(est.wizard_inputs ->> '_markupPct', '')::numeric,
              CASE WHEN dc.direct_cost > 0
                   THEN (COALESCE(est.subtotal, 0) - dc.direct_cost) / dc.direct_cost * 100
                   ELSE 0 END
            ) / 100)
      )::numeric, 2) AS pm_amt
    FROM public.estimates est
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(li2.quantity * (COALESCE(li2.material_cost, 0) + COALESCE(li2.labor_cost, 0))), 0) AS direct_cost
      FROM public.estimate_line_items li2 WHERE li2.estimate_id = est.id
    ) dc
    WHERE est.id = p_id
  ) e;
$$;

UPDATE public.warranty_items SET scope_item = replace(scope_item, 'Steele', 'Steel') WHERE scope_item LIKE '%Steele%';
UPDATE public.warranty_items SET scope_item = 'Pergola (Cedar & Pine)'  WHERE id = '7fe1f1c4-e985-4e88-b4b4-fbf6ab1387e7';
UPDATE public.warranty_items SET scope_item = 'Pavilion (Cedar & Pine)', labor_text = trim(labor_text) WHERE id = '7b0dfcb7-31ef-46d5-8a32-0e8256f0f4d0';
UPDATE public.products_services
   SET description = replace(description, 'materials itemizes separately', 'materials are itemized separately')
 WHERE description LIKE '%materials itemizes separately%';

-- Verify (expect sales_rep/reviews/sent_at keys, 0 typos left):
-- SELECT get_public_proposal(id) ? 'reviews' FROM estimates ORDER BY created_at DESC LIMIT 1;
-- SELECT count(*) FROM products_services WHERE description LIKE '%itemizes separately%';
