alter table public.compounds add column boundary jsonb
  constraint compounds_boundary_polygon check (
    boundary is null or (
      jsonb_typeof(boundary) = 'array' and jsonb_array_length(boundary) >= 3
      and not jsonb_path_exists(boundary, 'strict $[*] ? (@.type() != "array" || @.size() != 2)')
      and not jsonb_path_exists(boundary, 'strict $[*][*] ? (@.type() != "number")')
    )
  );
