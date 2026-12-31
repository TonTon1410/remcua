ALTER TABLE public.inquiries
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS admin_note text NOT NULL DEFAULT '';

ALTER TABLE public.inquiries
  DROP CONSTRAINT IF EXISTS inquiries_status_check;

ALTER TABLE public.inquiries
  ADD CONSTRAINT inquiries_status_check
  CHECK (status IN ('', 'contacted', 'quoted'));

ALTER TABLE public.inquiries ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  existing_policy record;
  inquiry_id_sequence text;
  product_id_sequence text;
BEGIN
  FOR existing_policy IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'inquiries'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.inquiries', existing_policy.policyname);
  END LOOP;

  FOR existing_policy IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'products'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.products', existing_policy.policyname);
  END LOOP;

  inquiry_id_sequence := pg_get_serial_sequence('public.inquiries', 'id');
  IF inquiry_id_sequence IS NOT NULL THEN
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO anon, authenticated', inquiry_id_sequence);
  END IF;

  product_id_sequence := pg_get_serial_sequence('public.products', 'id');
  IF product_id_sequence IS NOT NULL THEN
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO authenticated', product_id_sequence);
  END IF;
END
$$;

REVOKE ALL ON TABLE public.inquiries FROM PUBLIC, anon, authenticated;
GRANT INSERT (product_name, customer_name, phone, message)
  ON TABLE public.inquiries TO anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.inquiries TO authenticated;

CREATE POLICY "Public can submit quote inquiries"
  ON public.inquiries
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Admins can read quote inquiries"
  ON public.inquiries
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

CREATE POLICY "Admins can update quote inquiries"
  ON public.inquiries
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((SELECT auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.products FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.products TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.products TO authenticated;

DROP POLICY IF EXISTS "Public can read curtain products" ON public.products;
DROP POLICY IF EXISTS "Admins can insert curtain products" ON public.products;
DROP POLICY IF EXISTS "Admins can update curtain products" ON public.products;
DROP POLICY IF EXISTS "Admins can delete curtain products" ON public.products;

CREATE POLICY "Public can read curtain products"
  ON public.products
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Admins can insert curtain products"
  ON public.products
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

CREATE POLICY "Admins can update curtain products"
  ON public.products
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((SELECT auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

CREATE POLICY "Admins can delete curtain products"
  ON public.products
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "Admins can upload curtain images" ON storage.objects;
GRANT INSERT ON TABLE storage.objects TO authenticated;
CREATE POLICY "Admins can upload curtain images"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'curtains'
    AND (SELECT auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

-- Create the admin account in Supabase Auth first, then assign its trusted app_metadata:
-- UPDATE auth.users
-- SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
-- WHERE email = 'your-admin-email@example.com';
