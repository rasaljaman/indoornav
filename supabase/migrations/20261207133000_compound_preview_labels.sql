ALTER TABLE public.compounds
  ADD COLUMN IF NOT EXISTS preview_label_categories jsonb NOT NULL
  DEFAULT '["entrance","exit","reception","lift","stairs"]'::jsonb;
