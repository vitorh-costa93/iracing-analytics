-- Debit before issuing a Storage request. Failed or uncertain transfers stay charged.
create or replace function public.reserve_telemetry_download(p_bucket text, p_path text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  n bigint;
  tag text;
  today date := (clock_timestamp() at time zone 'UTC')::date;
begin
  if p_bucket in ('telemetry','telemetry-references') then
    select (metadata->>'size')::bigint, metadata->>'eTag' into n, tag
      from storage.objects where bucket_id=p_bucket and name=p_path;
  end if;
  if n is null or n<=0 or nullif(tag,'') is null then
    return jsonb_build_object('status','unavailable');
  end if;
  insert into public.telemetry_download_usage(day) values(today) on conflict(day) do nothing;
  -- PostgreSQL rechecks this predicate after waiting for the concurrent writer.
  update public.telemetry_download_usage set bytes=bytes+n, downloads=downloads+1
    where day=today and bytes<=104857600-n;
  if not found then
    update public.telemetry_download_usage set blocked=blocked+1 where day=today;
    return jsonb_build_object('status','blocked');
  end if;
  return jsonb_build_object('status','reserved','bytes',n,'etag',tag);
end $$;

create or replace function public.analytics_sync_snapshot()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'runs',(select jsonb_agg(r order by started_at desc) from
      (select sync_type,status,started_at,finished_at,error_message from public.sync_runs order by started_at desc limit 50) r),
    'results',(select imported_at from public.race_results order by imported_at desc limit 1),
    'laps',(select created_at from public.laps order by created_at desc limit 1),
    'setups',(select created_at from public.setup_files where source in ('ibt_setup','manual_commercial','garage61') order by created_at desc limit 1),
    'driver',(select jsonb_build_object('name',name,'iracingId',platform_driver_id::text) from public.drivers order by updated_at desc limit 1),
    'lastSeen',(select last_seen_at from public.agent_devices where enabled order by last_seen_at desc limit 1),
    'usage',(select jsonb_build_object('requests',requests,'bytes',bytes) from public.agent_usage where day=(now() at time zone 'UTC')::date),
    'reference',(select uploaded_at from public.telemetry_references order by uploaded_at desc limit 1),
    'changes',(select jsonb_build_object('results',invalidations->'results','laps',invalidations->'laps','reference',invalidations->'telemetry-ref')
       from public.analytics_cache_control where id)
  )
$$;

-- One ordered scan for streaks, rating reconstruction and winner gaps.
create or replace function public.analytics_career_rollup(p_driver uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'career',coalesce(jsonb_agg(jsonb_build_object('category',category,'raced_at',raced_at,'irating_delta',irating_delta)
      order by raced_at,id) filter(where category in ('formula_car','sports_car')), '[]'),
    'gaps',coalesce(jsonb_agg(jsonb_build_object('track_name',track_name,'car_name',car_name,'series_name',series_name,
      'laps',laps,'fastest_lap_time',fastest_lap_time,'class_fastest_lap_time',class_fastest_lap_time)
      order by raced_at,id) filter(where class_fastest_lap_time is not null), '[]')
  ) from public.race_results where driver_id=p_driver
$$;

revoke all on function public.reserve_telemetry_download(text,text) from public, anon, authenticated;
grant execute on function public.reserve_telemetry_download(text,text) to service_role;
revoke all on function public.analytics_sync_snapshot() from public, anon, authenticated;
grant execute on function public.analytics_sync_snapshot() to service_role;
revoke all on function public.analytics_career_rollup(uuid) from public, anon, authenticated;
grant execute on function public.analytics_career_rollup(uuid) to service_role;

-- Advance the last good snapshot during a stream of writes without calling it fresh.
create or replace function public.store_analytics_cache(p_key text,p_route text,p_tags text[],p_payload jsonb,p_version text,p_started_at timestamptz,p_ttl_seconds integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare invalidation timestamptz; total_bytes bigint; row_count integer; fresh boolean;
begin
  perform 1 from public.analytics_cache_control where id for update;
  select max(value::timestamptz) into invalidation from public.analytics_cache_control,
    lateral jsonb_each_text(invalidations) where id and key=any(p_tags);
  if octet_length(p_payload::text)>1572864 then return false; end if;
  if exists(select 1 from public.analytics_response_cache where key=p_key and generated_at>p_started_at) then return false; end if;
  fresh := invalidation is null or invalidation<=p_started_at;
  delete from public.analytics_response_cache where generated_at<now()-interval '14 days'
    or (generated_at<now()-interval '7 days' and coalesce(lease_until,'epoch')<=now()
        and version in ('reference-v1','comparison-v1','comparison-v2','comparison-list-v3',
          'race-debrief-v2','race-debrief-v3','race-debrief-v4','active-week-v2','active-week-v3','overview-v1','plan-v1'));
  select count(*),coalesce(sum(octet_length(payload::text)),0) into row_count,total_bytes
    from public.analytics_response_cache where key<>p_key;
  if row_count>=512 or total_bytes+octet_length(p_payload::text)>67108864 then return false; end if;
  insert into public.analytics_response_cache(key,route,tags,payload,version,generated_at,refresh_after,invalidated_at)
    values(p_key,p_route,p_tags,p_payload,p_version,p_started_at,
      case when fresh then p_started_at+make_interval(secs=>greatest(p_ttl_seconds,120)) else invalidation end,
      coalesce(invalidation,'epoch'))
    on conflict(key) do update set route=excluded.route,tags=excluded.tags,payload=excluded.payload,
      version=excluded.version,generated_at=excluded.generated_at,refresh_after=excluded.refresh_after,
      invalidated_at=excluded.invalidated_at,lease_until=null;
  -- False keeps the live response no-store; the saved copy is explicitly STALE.
  return fresh;
end $$;

notify pgrst, 'reload schema';
