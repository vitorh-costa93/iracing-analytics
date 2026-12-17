create or replace function public.analytics_history_meta()
returns json language sql stable security invoker set search_path = '' as $$
  select json_build_object(
    'driver',(select json_build_object('id',id) from public.drivers order by updated_at desc limit 1),
    'summary',(select coalesce(json_agg(s),'[]') from (select season_id,season_name from public.v_season_summary) s),
    'calendar',(select coalesce(json_agg(c),'[]') from (select season_id,season_start from public.v_season_calendar) c),
    'histPerf',(select coalesce(json_agg(h),'[]') from
      (select car,car_class from public.v_historical_performance where car_class is not null) h)
  )
$$;
revoke all on function public.analytics_history_meta() from public,anon,authenticated;
grant execute on function public.analytics_history_meta() to service_role;

-- Single scalar responses avoid PostgREST row truncation. Keep tuple order in sync with history-data.ts.
create or replace function public.analytics_history_races(p_driver uuid,p_start timestamptz,p_end timestamptz)
returns json language sql stable security invoker set search_path = '' as $$
  select coalesce(json_agg(json_build_array(irstats_race_id,raced_at,category,car_name,track_name,
    series_name,irating_delta,finish_position,fastest_lap_time,class_fastest_lap_time,laps)
    order by raced_at desc,id), '[]'::json)
  from public.race_results
  where driver_id=p_driver and (p_start is null or raced_at>=p_start)
    and (p_end is null or raced_at<p_end)
$$;

-- Same driver selection as raceFieldMetrics: first is_me in cust_id order.
-- Keep non-starters and null classes, but never send names or customer IDs.
create or replace function public.analytics_history_field(p_ids bigint[])
returns json language sql stable security invoker set search_path = '' as $$
  with participants as (
    select subsession_id,cust_id,car_class_id,laps_complete,best_lap_time,oldi_rating,
      newi_rating,finish_position_in_class,is_me,
      first_value(car_class_id) over w as my_class, first_value(is_me) over w as has_driver
    from public.race_field_results
    where sim_session_type='race' and subsession_id=any(p_ids) and cardinality(p_ids)<=200
    window w as (partition by subsession_id order by is_me desc nulls last,cust_id)
  )
  select coalesce(json_agg(json_build_array(subsession_id,car_class_id,laps_complete,best_lap_time,
    oldi_rating,newi_rating,finish_position_in_class,is_me) order by subsession_id,cust_id),'[]'::json)
  from participants where has_driver and car_class_id is not distinct from my_class
$$;

revoke all on function public.analytics_history_races(uuid,timestamptz,timestamptz) from public,anon,authenticated;
revoke all on function public.analytics_history_field(bigint[]) from public,anon,authenticated;
grant execute on function public.analytics_history_races(uuid,timestamptz,timestamptz) to service_role;
grant execute on function public.analytics_history_field(bigint[]) to service_role;
notify pgrst, 'reload schema';
