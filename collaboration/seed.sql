DO $$
DECLARE
  ids uuid[] := ARRAY['eeeeeeee-eeee-4eee-8eee-000000000001','eeeeeeee-eeee-4eee-8eee-000000000002',
    'eeeeeeee-eeee-4eee-8eee-000000000003','eeeeeeee-eeee-4eee-8eee-000000000004','eeeeeeee-eeee-4eee-8eee-000000000005']::uuid[];
  course_id uuid;
  i integer;
  j integer;
BEGIN
  IF current_database() !~ '^ensemble_qa_[a-z0-9_]+$' THEN RAISE EXCEPTION 'Disposable database required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = ids[1]) THEN
    INSERT INTO courses(title,is_free,is_published) VALUES ('Code Pratique QA',false,true) RETURNING id INTO course_id;
    FOR i IN 1..5 LOOP
      INSERT INTO users(id,email,password_hash,name,phone,class,branch,role,email_verified)
      VALUES (ids[i],'ensemble-qa-'||i||'@example.invalid','disabled','Élève QA '||i,'22000000','bac','informatique','user',true);
      INSERT INTO enrollments(user_id,course_id) VALUES (ids[i],course_id);
      INSERT INTO student_profiles(user_id,username,display_name,display_name_search,rules_version,rules_accepted_at)
      VALUES (ids[i],'qa.student.'||chr(96+i),'Élève QA '||i,'eleve qa '||i,'2026-11-28',now());
    END LOOP;
    FOR i IN 1..3 LOOP
      FOR j IN i+1..4 LOOP
        INSERT INTO student_connections(user_low,user_high,requester_id,status,responded_at)
        VALUES (ids[i],ids[j],ids[i],'accepted',now());
      END LOOP;
    END LOOP;
  END IF;
  -- One independent synthetic owner per room respects the open-room uniqueness rule.
  FOR i IN 1..52 LOOP
    INSERT INTO users(id,email,password_hash,name,role)
    VALUES (('bbbbbbbb-bbbb-4bbb-8bbb-'||lpad(i::text,12,'0'))::uuid,
      'fixture-owner-'||i||'@example.invalid','disabled','Fixture owner '||i,'user')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO practice_rooms(id,owner_id,starter)
    VALUES (('aaaaaaaa-aaaa-4aaa-8aaa-'||lpad(i::text,12,'0'))::uuid,
      ('bbbbbbbb-bbbb-4bbb-8bbb-'||lpad(i::text,12,'0'))::uuid,'')
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
END $$;
