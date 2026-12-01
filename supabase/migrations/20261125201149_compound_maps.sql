-- Compound coordinates are local metres from the north-west corner.
create table public.compounds (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  width_m integer not null check (width_m between 10 and 20000),
  height_m integer not null check (height_m between 10 and 20000),
  created_at timestamptz not null default now()
);
create index compounds_org_idx on public.compounds(org_id);
create table public.compound_features (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete cascade,
  kind text not null check (kind in ('building','road','footpath','crossing','parking','accessible_parking','park','garden','plaza','sports','water','tree','gate','entrance','bus_stop','bike_rack','dropoff','bench','toilet','drinking_water','assembly','information')),
  name text not null check (btrim(name) <> ''),
  points jsonb not null check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) > 0),
  access_point jsonb check (jsonb_typeof(access_point) = 'array' and jsonb_array_length(access_point) = 2),
  building_id uuid references public.buildings(id) on delete cascade,
  entrance_node_id uuid references public.nodes(id) on delete set null,
  revision integer not null default 1,
  check ((kind <> 'building' or building_id is not null) and (building_id is null or kind in ('building','entrance'))),
  check (entrance_node_id is null or (kind = 'entrance' and building_id is not null))
);
create index compound_features_compound_idx on public.compound_features(compound_id);
create index compound_features_building_idx on public.compound_features(building_id);
create index compound_features_entrance_idx on public.compound_features(entrance_node_id);
create unique index one_footprint_per_building on public.compound_features(building_id) where kind = 'building';

alter table public.compounds enable row level security;
alter table public.compound_features enable row level security;
grant select on public.compounds, public.compound_features to anon, authenticated;
grant insert, update, delete on public.compounds, public.compound_features to authenticated;
create policy compound_read on public.compounds for select using (true);
create policy feature_read on public.compound_features for select using (true);
create policy compound_manage on public.compounds for all to authenticated
  using (org_id = (select public.get_user_org_id()) or (select public.get_user_role()) = 'super_admin')
  with check (org_id = (select public.get_user_org_id()) or (select public.get_user_role()) = 'super_admin');
create policy feature_manage on public.compound_features for all to authenticated
  using (compound_id in (select id from public.compounds where org_id = (select public.get_user_org_id())) or (select public.get_user_role()) = 'super_admin')
  with check (compound_id in (select id from public.compounds where org_id = (select public.get_user_org_id())) or (select public.get_user_role()) = 'super_admin');

create function public.check_compound_feature() returns trigger
language plpgsql security invoker set search_path = pg_catalog, public as $$
declare site public.compounds; vertex jsonb; required_vertices integer;
begin
  select * into strict site from public.compounds where id = new.compound_id;
  required_vertices := case when new.kind in ('building','parking','accessible_parking','park','garden','plaza','sports','water') then 3
    when new.kind in ('road','footpath','crossing') then 2 else 1 end;
  if jsonb_array_length(new.points) < required_vertices or
     (required_vertices = 1 and jsonb_array_length(new.points) <> 1) then
    raise exception 'Invalid number of vertices for this place';
  end if;
  for vertex in select value from jsonb_array_elements(new.points) union all select new.access_point where new.access_point is not null loop
    if jsonb_typeof(vertex) <> 'array' or jsonb_array_length(vertex) <> 2 or
       jsonb_typeof(vertex->0) <> 'number' or jsonb_typeof(vertex->1) <> 'number' or
       (vertex->>0)::numeric not between 0 and site.width_m or (vertex->>1)::numeric not between 0 and site.height_m then
      raise exception 'Map coordinates must be within the compound';
    end if;
  end loop;
  if new.building_id is not null and not exists (
    select 1 from public.compounds c join public.buildings b on b.org_id = c.org_id
    where c.id = new.compound_id and b.id = new.building_id
  ) then raise exception 'Building must belong to this organization'; end if;
  if new.entrance_node_id is not null and not exists (
    select 1 from public.nodes n join public.floors f on f.id = n.floor_id
    where n.id = new.entrance_node_id and n.type = 'entrance' and f.building_id = new.building_id
  ) then raise exception 'Choose an entrance node in this building'; end if;
  if tg_op = 'UPDATE' then new.revision := old.revision + 1; end if;
  return new;
end $$;
create trigger check_feature before insert or update on public.compound_features
  for each row execute function public.check_compound_feature();

-- Create a building, ground floor and footprint together, preserving independent
-- building/floor IDs used by all existing maps and printed QR codes.
create function public.create_mapped_building(p_compound uuid, p_name text, p_points jsonb, p_id uuid)
returns public.compound_features language plpgsql security invoker set search_path = pg_catalog, public as $$
declare b uuid; feature public.compound_features;
begin
  insert into public.buildings(org_id, name)
    select org_id, btrim(p_name) from public.compounds where id = p_compound returning id into strict b;
  insert into public.floors(building_id, name, level) values (b, 'Ground floor', 0);
  insert into public.compound_features(id, compound_id, building_id, kind, name, points)
    values (p_id,p_compound,b,'building',btrim(p_name),p_points) returning * into feature;
  return feature;
end $$;
revoke all on function public.create_mapped_building(uuid,text,jsonb,uuid) from public, anon;
grant execute on function public.create_mapped_building(uuid,text,jsonb,uuid) to authenticated;

alter table public.floors add column if not exists blueprint_url text;
alter table public.nodes add column if not exists label text;
alter table public.rooms drop constraint if exists rooms_category_check;
alter table public.rooms add constraint rooms_category_check check (category in
  ('room','hall','classroom','auditorium','shop','gym','cafeteria','library','reception','clinic','storage','corridor','ramp','exit','meeting','lab','office','department','washroom','stairs','lift','entrance','other')) not valid;
alter table public.rooms add column access_node_id uuid references public.nodes(id) on delete set null;
create index rooms_access_node_idx on public.rooms(access_node_id);
create function public.check_room_access() returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  if new.access_node_id is not null and not exists (select 1 from public.nodes where id = new.access_node_id and floor_id = new.floor_id) then
    raise exception 'Choose a door or corridor node on this floor';
  end if;
  return new;
end $$;
create trigger check_room_access before insert or update of floor_id, access_node_id on public.rooms
  for each row execute function public.check_room_access();
alter table public.nodes drop constraint if exists nodes_type_check;
alter table public.nodes add constraint nodes_type_check check (type in ('junction','stairs','lift','elevator','ramp','entrance','room_door')) not valid;

alter table public.floors add column map_revision integer not null default 0;
create function public.save_floor_plan(p_floor uuid, p_revision integer, p_map jsonb, p_removed jsonb)
returns integer language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_revision integer;
begin
  update public.floors set map_revision = map_revision + 1, blueprint_url = p_map->>'blueprint'
    where id = p_floor and map_revision = p_revision returning map_revision into v_revision;
  if not found then raise exception 'The floor has changed. Reload it before saving.'; end if;
  delete from public.qr_points q using public.nodes n where q.node_id=n.id and n.floor_id=p_floor and q.id in (select value::uuid from jsonb_array_elements_text(p_removed->'qrPoints'));
  delete from public.doors d using public.walls w where d.wall_id=w.id and w.floor_id=p_floor and d.id in (select value::uuid from jsonb_array_elements_text(p_removed->'doors'));
  delete from public.edges e using public.nodes n where e.from_node=n.id and n.floor_id=p_floor and e.id in (select value::uuid from jsonb_array_elements_text(p_removed->'edges'));
  delete from public.rooms where floor_id=p_floor and id in (select value::uuid from jsonb_array_elements_text(p_removed->'rooms'));
  delete from public.nodes where floor_id=p_floor and id in (select value::uuid from jsonb_array_elements_text(p_removed->'nodes'));
  delete from public.walls where floor_id=p_floor and id in (select value::uuid from jsonb_array_elements_text(p_removed->'walls'));

  insert into public.walls(id,floor_id,x1,y1,x2,y2,thickness)
    select id,p_floor,x1,y1,x2,y2,coalesce(thickness,12) from jsonb_populate_recordset(null::public.walls,p_map->'walls')
    on conflict(id) do update set x1=excluded.x1,y1=excluded.y1,x2=excluded.x2,y2=excluded.y2,thickness=excluded.thickness where walls.floor_id=p_floor;
  insert into public.nodes(id,floor_id,x,y,type,label)
    select id,p_floor,x,y,type,label from jsonb_populate_recordset(null::public.nodes,p_map->'nodes')
    on conflict(id) do update set x=excluded.x,y=excluded.y,type=excluded.type,label=excluded.label where nodes.floor_id=p_floor;
  insert into public.rooms(id,floor_id,name,shape_data,category,color,access_node_id)
    select id,p_floor,name,shape_data,category,color,access_node_id from jsonb_populate_recordset(null::public.rooms,p_map->'rooms')
    on conflict(id) do update set name=excluded.name,shape_data=excluded.shape_data,category=excluded.category,color=excluded.color,access_node_id=excluded.access_node_id where rooms.floor_id=p_floor;
  if exists(select 1 from jsonb_populate_recordset(null::public.edges,p_map->'edges') e
    where not exists(select 1 from public.nodes n where n.id=e.from_node and n.floor_id=p_floor)
       or not exists(select 1 from public.nodes n where n.id=e.to_node and n.floor_id=p_floor))
    then raise exception 'Corridor endpoints must be on this floor'; end if;
  if exists(select 1 from jsonb_populate_recordset(null::public.doors,p_map->'doors') d where not exists(select 1 from public.walls w where w.id=d.wall_id and w.floor_id=p_floor))
    then raise exception 'Door must be attached to a wall on this floor'; end if;
  if exists(select 1 from jsonb_populate_recordset(null::public.qr_points,p_map->'qrPoints') q where not exists(select 1 from public.nodes n where n.id=q.node_id and n.floor_id=p_floor))
    then raise exception 'QR anchor must be on this floor'; end if;
  insert into public.edges(id,from_node,to_node,weight)
    select id,from_node,to_node,weight from jsonb_populate_recordset(null::public.edges,p_map->'edges')
    on conflict(id) do update set weight=excluded.weight where edges.from_node=excluded.from_node and edges.to_node=excluded.to_node;
  insert into public.doors(id,wall_id,position_along_wall,width,swing_direction)
    select id,wall_id,position_along_wall,width,swing_direction from jsonb_populate_recordset(null::public.doors,p_map->'doors')
    on conflict(id) do update set position_along_wall=excluded.position_along_wall,width=excluded.width,swing_direction=excluded.swing_direction where doors.wall_id=excluded.wall_id;
  insert into public.qr_points(id,node_id,qr_code_value)
    select id,node_id,qr_code_value from jsonb_populate_recordset(null::public.qr_points,p_map->'qrPoints')
    on conflict(id) do nothing;
  return v_revision;
end $$;
revoke all on function public.save_floor_plan(uuid,integer,jsonb,jsonb) from public, anon;
grant execute on function public.save_floor_plan(uuid,integer,jsonb,jsonb) to authenticated;
