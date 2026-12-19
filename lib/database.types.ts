
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "attendance": {
                  Row: {
                    "employee_id": string,"marked_at": string,"marked_by": string | null,"meeting_id": string,"project_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "employee_id": string,"marked_at"?: string,"marked_by"?: string | null,"meeting_id": string,"project_id": string
                  }
                  Update: {
                    "employee_id"?: string,"marked_at"?: string,"marked_by"?: string | null,"meeting_id"?: string,"project_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "attendance_employee_id_project_id_fkey"
      columns: ["employee_id","project_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","project_id"]
    },{
      foreignKeyName: "attendance_marked_by_fkey"
      columns: ["marked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendance_meeting_id_project_id_fkey"
      columns: ["meeting_id","project_id"]
isOneToOne: false
      referencedRelation: "meetings"
      referencedColumns: ["id","project_id"]
    }
                  ]
                },"attention_settings": {
                  Row: {
                    "morning_email": boolean,"morning_sent_on": string | null,"panel_session": string | null,"profile_id": string,"show_tips": boolean,"unread_since": string
                  }
                  ComputedFields: never
                  Insert: {
                    "morning_email"?: boolean,"morning_sent_on"?: string | null,"panel_session"?: string | null,"profile_id"?: string,"show_tips"?: boolean,"unread_since"?: string
                  }
                  Update: {
                    "morning_email"?: boolean,"morning_sent_on"?: string | null,"panel_session"?: string | null,"profile_id"?: string,"show_tips"?: boolean,"unread_since"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "attention_settings_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"after": Json | null,"before": Json | null,"created_at": string,"entity": string,"entity_id": string,"id": number,"related_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"entity": string,"entity_id": string,"id"?: never,"related_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"entity"?: string,"entity_id"?: string,"id"?: never,"related_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"blocker_events": {
                  Row: {
                    "actor_id": string | null,"blocker_id": string,"created_at": string,"id": string,"item_id": string | null,"kind": string,"note": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"blocker_id": string,"created_at"?: string,"id"?: string,"item_id"?: string | null,"kind": string,"note"?: string | null
                  }
                  Update: {
                    "actor_id"?: string | null,"blocker_id"?: string,"created_at"?: string,"id"?: string,"item_id"?: string | null,"kind"?: string,"note"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "blocker_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blocker_events_blocker_id_fkey"
      columns: ["blocker_id"]
isOneToOne: false
      referencedRelation: "blockers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blocker_events_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "work_items"
      referencedColumns: ["id"]
    }
                  ]
                },"blockers": {
                  Row: {
                    "blocked_item_id": string | null,"created_at": string,"id": string,"project_id": string,"raised_by": string,"resolution_note": string | null,"resolved_at": string | null,"resolved_by": string | null,"taken_at": string | null,"taken_by": string | null,"unblocker_id": string | null,"what": string,"why": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_item_id"?: string | null,"created_at"?: string,"id"?: string,"project_id": string,"raised_by": string,"resolution_note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"taken_at"?: string | null,"taken_by"?: string | null,"unblocker_id"?: string | null,"what": string,"why": string
                  }
                  Update: {
                    "blocked_item_id"?: string | null,"created_at"?: string,"id"?: string,"project_id"?: string,"raised_by"?: string,"resolution_note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"taken_at"?: string | null,"taken_by"?: string | null,"unblocker_id"?: string | null,"what"?: string,"why"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "blockers_blocked_item_fkey"
      columns: ["blocked_item_id"]
isOneToOne: false
      referencedRelation: "work_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blockers_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blockers_raised_by_fkey"
      columns: ["raised_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blockers_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blockers_taken_by_fkey"
      columns: ["taken_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blockers_unblocker_id_fkey"
      columns: ["unblocker_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"calendar_links": {
                  Row: {
                    "created_at": string,"profile_id": string,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"profile_id": string,"token_hash": string
                  }
                  Update: {
                    "created_at"?: string,"profile_id"?: string,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "calendar_links_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"catch_up_marks": {
                  Row: {
                    "caught_up_at": string,"profile_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "caught_up_at"?: string,"profile_id"?: string
                  }
                  Update: {
                    "caught_up_at"?: string,"profile_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "catch_up_marks_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"dismissed_tips": {
                  Row: {
                    "dismissed_at": string,"profile_id": string,"tip": string
                  }
                  ComputedFields: never
                  Insert: {
                    "dismissed_at"?: string,"profile_id"?: string,"tip": string
                  }
                  Update: {
                    "dismissed_at"?: string,"profile_id"?: string,"tip"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "dismissed_tips_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"email_conversations": {
                  Row: {
                    "created_at": string,"id": string,"last_activity_at": string,"project_id": string,"started_by": string | null,"subject": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"last_activity_at"?: string,"project_id": string,"started_by"?: string | null,"subject": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"last_activity_at"?: string,"project_id"?: string,"started_by"?: string | null,"subject"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_conversations_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_conversations_started_by_fkey"
      columns: ["started_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"email_log": {
                  Row: {
                    "attempts": number,"created_at": string,"delivery": string | null,"employee_id": string | null,"error": string | null,"id": string,"key": string,"kind": Database["public"]['Enums']["email_kind"],"profile_id": string | null,"project_id": string,"recipient": string,"report_id": string | null,"resend_id": string | null,"sent_at": string | null,"started_at": string | null,"status": Database["public"]['Enums']["email_status"],"week_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"delivery"?: string | null,"employee_id"?: string | null,"error"?: string | null,"id"?: string,"key": string,"kind": Database["public"]['Enums']["email_kind"],"profile_id"?: string | null,"project_id": string,"recipient": string,"report_id"?: string | null,"resend_id"?: string | null,"sent_at"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["email_status"],"week_start": string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"delivery"?: string | null,"employee_id"?: string | null,"error"?: string | null,"id"?: string,"key"?: string,"kind"?: Database["public"]['Enums']["email_kind"],"profile_id"?: string | null,"project_id"?: string,"recipient"?: string,"report_id"?: string | null,"resend_id"?: string | null,"sent_at"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["email_status"],"week_start"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_log_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_log_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_log_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_log_report_id_fkey"
      columns: ["report_id"]
isOneToOne: false
      referencedRelation: "weekly_reports"
      referencedColumns: ["id"]
    }
                  ]
                },"email_recipients": {
                  Row: {
                    "address": string,"email_id": string,"employee_id": string | null,"id": string,"message_id": string | null,"released_at": string | null,"resend_id": string | null,"status": string,"token": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address": string,"email_id": string,"employee_id"?: string | null,"id"?: string,"message_id"?: string | null,"released_at"?: string | null,"resend_id"?: string | null,"status"?: string,"token"?: string | null
                  }
                  Update: {
                    "address"?: string,"email_id"?: string,"employee_id"?: string | null,"id"?: string,"message_id"?: string | null,"released_at"?: string | null,"resend_id"?: string | null,"status"?: string,"token"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_recipients_email_id_fkey"
      columns: ["email_id"]
isOneToOne: false
      referencedRelation: "emails"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_recipients_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    }
                  ]
                },"email_reply_addresses": {
                  Row: {
                    "conversation_id": string,"employee_id": string,"profile_id": string,"token": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conversation_id": string,"employee_id": string,"profile_id": string,"token"?: string
                  }
                  Update: {
                    "conversation_id"?: string,"employee_id"?: string,"profile_id"?: string,"token"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_reply_addresses_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "email_conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_reply_addresses_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_reply_addresses_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"email_settings": {
                  Row: {
                    "digests": boolean,"profile_id": string,"submissions": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "digests"?: boolean,"profile_id"?: string,"submissions"?: boolean
                  }
                  Update: {
                    "digests"?: boolean,"profile_id"?: string,"submissions"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_settings_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"emails": {
                  Row: {
                    "answers": string | null,"attachment_names": (string)[],"conversation_id": string,"direction": string,"employee_id": string | null,"from_address": string,"happened_at": string,"id": string,"message_ids": (string)[],"problem": string | null,"received_id": string | null,"subject": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answers"?: string | null,"attachment_names"?: (string)[],"conversation_id": string,"direction": string,"employee_id"?: string | null,"from_address": string,"happened_at"?: string,"id"?: string,"message_ids"?: (string)[],"problem"?: string | null,"received_id"?: string | null,"subject": string
                  }
                  Update: {
                    "answers"?: string | null,"attachment_names"?: (string)[],"conversation_id"?: string,"direction"?: string,"employee_id"?: string | null,"from_address"?: string,"happened_at"?: string,"id"?: string,"message_ids"?: (string)[],"problem"?: string | null,"received_id"?: string | null,"subject"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "emails_answers_fkey"
      columns: ["answers"]
isOneToOne: false
      referencedRelation: "emails"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emails_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "email_conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emails_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    }
                  ]
                },"employee_requests": {
                  Row: {
                    "created_at": string,"email": string,"employee_id": string | null,"full_name": string,"profile_id": string,"project_id": string,"reject_reason": string | null,"status": Database["public"]['Enums']["employee_request_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"employee_id"?: string | null,"full_name": string,"profile_id": string,"project_id": string,"reject_reason"?: string | null,"status"?: Database["public"]['Enums']["employee_request_status"]
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"employee_id"?: string | null,"full_name"?: string,"profile_id"?: string,"project_id"?: string,"reject_reason"?: string | null,"status"?: Database["public"]['Enums']["employee_request_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "employee_requests_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employee_requests_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"employees": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"email": string | null,"employee_id": string | null,"erased_at": string | null,"full_name": string,"id": string,"left_on": string | null,"moved_on": string | null,"moved_to": string | null,"notes": string | null,"person_id": string,"phone": string | null,"profile_id": string | null,"project_id": string,"start_date": string,"status": Database["public"]['Enums']["employee_status"],"updated_at": string,"signed_in": boolean | null
                  }
                  ComputedFields: "signed_in"
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"email"?: string | null,"employee_id"?: string | null,"erased_at"?: string | null,"full_name": string,"id"?: string,"left_on"?: string | null,"moved_on"?: string | null,"moved_to"?: string | null,"notes"?: string | null,"person_id"?: string,"phone"?: string | null,"profile_id"?: string | null,"project_id": string,"start_date": string,"status"?: Database["public"]['Enums']["employee_status"],"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"email"?: string | null,"employee_id"?: string | null,"erased_at"?: string | null,"full_name"?: string,"id"?: string,"left_on"?: string | null,"moved_on"?: string | null,"moved_to"?: string | null,"notes"?: string | null,"person_id"?: string,"phone"?: string | null,"profile_id"?: string | null,"project_id"?: string,"start_date"?: string,"status"?: Database["public"]['Enums']["employee_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "employees_moved_to_fkey"
      columns: ["moved_to"]
isOneToOne: true
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "as_busy": boolean,"created_at": string,"end_at": string | null,"ends_on": string | null,"id": string,"location": string | null,"notes": string | null,"profile_id": string,"project_id": string | null,"shared_with": (string)[],"sharing": Database["public"]['Enums']["sharing_level"] | null,"start_at": string | null,"starts_on": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "as_busy"?: boolean,"created_at"?: string,"end_at"?: string | null,"ends_on"?: string | null,"id"?: string,"location"?: string | null,"notes"?: string | null,"profile_id"?: string,"project_id"?: string | null,"shared_with"?: (string)[],"sharing"?: Database["public"]['Enums']["sharing_level"] | null,"start_at"?: string | null,"starts_on"?: string | null,"title": string
                  }
                  Update: {
                    "as_busy"?: boolean,"created_at"?: string,"end_at"?: string | null,"ends_on"?: string | null,"id"?: string,"location"?: string | null,"notes"?: string | null,"profile_id"?: string,"project_id"?: string | null,"shared_with"?: (string)[],"sharing"?: Database["public"]['Enums']["sharing_level"] | null,"start_at"?: string | null,"starts_on"?: string | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"feedback": {
                  Row: {
                    "app_version": string | null,"browser": string | null,"created_at": string,"details": string | null,"fixed_in": string | null,"fixed_on": string | null,"id": string,"impact": string,"kind": string,"page": string | null,"screenshot": string | null,"sender_id": string | null,"sender_role": string,"sender_seen_at": string,"status": string,"status_reason": string | null,"time_zone": string | null,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app_version"?: string | null,"browser"?: string | null,"created_at"?: string,"details"?: string | null,"fixed_in"?: string | null,"fixed_on"?: string | null,"id"?: string,"impact": string,"kind": string,"page"?: string | null,"screenshot"?: string | null,"sender_id"?: string | null,"sender_role": string,"sender_seen_at"?: string,"status"?: string,"status_reason"?: string | null,"time_zone"?: string | null,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "app_version"?: string | null,"browser"?: string | null,"created_at"?: string,"details"?: string | null,"fixed_in"?: string | null,"fixed_on"?: string | null,"id"?: string,"impact"?: string,"kind"?: string,"page"?: string | null,"screenshot"?: string | null,"sender_id"?: string | null,"sender_role"?: string,"sender_seen_at"?: string,"status"?: string,"status_reason"?: string | null,"time_zone"?: string | null,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "feedback_sender_id_fkey"
      columns: ["sender_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"feedback_events": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"feedback_id": string,"fixed_in": string | null,"id": string,"kind": string,"note": string | null,"status": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"feedback_id": string,"fixed_in"?: string | null,"id"?: string,"kind": string,"note"?: string | null,"status"?: string | null
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"feedback_id"?: string,"fixed_in"?: string | null,"id"?: string,"kind"?: string,"note"?: string | null,"status"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "feedback_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "feedback_events_feedback_id_fkey"
      columns: ["feedback_id"]
isOneToOne: false
      referencedRelation: "feedback"
      referencedColumns: ["id"]
    }
                  ]
                },"github_accounts": {
                  Row: {
                    "connected_at": string,"employee_id": string,"github_user_id": number,"login": string
                  }
                  ComputedFields: never
                  Insert: {
                    "connected_at"?: string,"employee_id": string,"github_user_id": number,"login": string
                  }
                  Update: {
                    "connected_at"?: string,"employee_id"?: string,"github_user_id"?: number,"login"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "github_accounts_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: true
      referencedRelation: "employees"
      referencedColumns: ["id"]
    }
                  ]
                },"hidden_todos": {
                  Row: {
                    "key": string,"profile_id": string,"until": string
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"profile_id"?: string,"until": string
                  }
                  Update: {
                    "key"?: string,"profile_id"?: string,"until"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hidden_todos_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_answers": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"author_id": string | null,"body": string,"created_at": string,"folded_version": number | null,"id": string,"question_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"author_id"?: string | null,"body": string,"created_at"?: string,"folded_version"?: number | null,"id"?: string,"question_id": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"author_id"?: string | null,"body"?: string,"created_at"?: string,"folded_version"?: number | null,"id"?: string,"question_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_answers_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_answers_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_answers_question_id_fkey"
      columns: ["question_id"]
isOneToOne: false
      referencedRelation: "knowledge_questions"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_confirmations": {
                  Row: {
                    "confirmed_at": string,"page_id": string,"profile_id": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "confirmed_at"?: string,"page_id": string,"profile_id": string,"version": number
                  }
                  Update: {
                    "confirmed_at"?: string,"page_id"?: string,"profile_id"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_confirmations_page_id_fkey"
      columns: ["page_id"]
isOneToOne: false
      referencedRelation: "knowledge_pages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_confirmations_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_drafts": {
                  Row: {
                    "base_version": number | null,"body": string,"created_at": string,"id": string,"note": string | null,"page_id": string | null,"project_id": string | null,"published_page_id": string | null,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"section_id": string,"status": string,"title": string,"updated_at": string,"writer_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "base_version"?: number | null,"body"?: string,"created_at"?: string,"id"?: string,"note"?: string | null,"page_id"?: string | null,"project_id"?: string | null,"published_page_id"?: string | null,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"section_id": string,"status"?: string,"title": string,"updated_at"?: string,"writer_id"?: string | null
                  }
                  Update: {
                    "base_version"?: number | null,"body"?: string,"created_at"?: string,"id"?: string,"note"?: string | null,"page_id"?: string | null,"project_id"?: string | null,"published_page_id"?: string | null,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"section_id"?: string,"status"?: string,"title"?: string,"updated_at"?: string,"writer_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_drafts_page_id_fkey"
      columns: ["page_id"]
isOneToOne: false
      referencedRelation: "knowledge_pages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_drafts_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_drafts_published_page_id_fkey"
      columns: ["published_page_id"]
isOneToOne: false
      referencedRelation: "knowledge_pages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_drafts_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_drafts_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "knowledge_sections"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_drafts_writer_id_fkey"
      columns: ["writer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_pages": {
                  Row: {
                    "archived": boolean,"body": string,"created_at": string,"created_by": string | null,"emailed_rules_version": number,"id": string,"position": number,"project_id": string | null,"required": string | null,"required_project_id": string | null,"rules_version": number,"section_id": string,"title": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"body"?: string,"created_at"?: string,"created_by"?: string | null,"emailed_rules_version"?: number,"id"?: string,"position"?: number,"project_id"?: string | null,"required"?: string | null,"required_project_id"?: string | null,"rules_version"?: number,"section_id": string,"title": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "archived"?: boolean,"body"?: string,"created_at"?: string,"created_by"?: string | null,"emailed_rules_version"?: number,"id"?: string,"position"?: number,"project_id"?: string | null,"required"?: string | null,"required_project_id"?: string | null,"rules_version"?: number,"section_id"?: string,"title"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_pages_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_pages_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_pages_required_project_id_fkey"
      columns: ["required_project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_pages_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "knowledge_sections"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_pages_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_questions": {
                  Row: {
                    "asker_id": string | null,"body": string,"created_at": string,"id": string,"page_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asker_id"?: string | null,"body": string,"created_at"?: string,"id"?: string,"page_id": string
                  }
                  Update: {
                    "asker_id"?: string | null,"body"?: string,"created_at"?: string,"id"?: string,"page_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_questions_asker_id_fkey"
      columns: ["asker_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_questions_page_id_fkey"
      columns: ["page_id"]
isOneToOne: false
      referencedRelation: "knowledge_pages"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_sections": {
                  Row: {
                    "archived": boolean,"created_at": string,"created_by": string | null,"id": string,"position": number,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"id"?: string,"position"?: number,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"id"?: string,"position"?: number,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_sections_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_versions": {
                  Row: {
                    "author_id": string | null,"body": string,"change": string,"created_at": string,"id": string,"note": string | null,"number": number,"page_id": string,"published_by": string | null,"restored_from": number | null,"suggestion_id": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"body": string,"change": string,"created_at"?: string,"id"?: string,"note"?: string | null,"number": number,"page_id": string,"published_by"?: string | null,"restored_from"?: number | null,"suggestion_id"?: string | null,"title": string
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"change"?: string,"created_at"?: string,"id"?: string,"note"?: string | null,"number"?: number,"page_id"?: string,"published_by"?: string | null,"restored_from"?: number | null,"suggestion_id"?: string | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_versions_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_versions_page_id_fkey"
      columns: ["page_id"]
isOneToOne: false
      referencedRelation: "knowledge_pages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_versions_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"leaver_notes": {
                  Row: {
                    "created_at": string,"employee_id": string | null,"id": string,"note": string,"profile_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"employee_id"?: string | null,"id"?: string,"note": string,"profile_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"employee_id"?: string | null,"id"?: string,"note"?: string,"profile_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "leaver_notes_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: true
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leaver_notes_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"manager_invite_access": {
                  Row: {
                    "invite_id": string,"level": Database["public"]['Enums']["access_level"],"project_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "invite_id": string,"level": Database["public"]['Enums']["access_level"],"project_id": string
                  }
                  Update: {
                    "invite_id"?: string,"level"?: Database["public"]['Enums']["access_level"],"project_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "manager_invite_access_invite_id_fkey"
      columns: ["invite_id"]
isOneToOne: false
      referencedRelation: "manager_invites"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "manager_invite_access_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"manager_invites": {
                  Row: {
                    "email": string,"expires_at": string,"full_name": string,"id": string,"invited_at": string,"invited_by": string | null,"revoked_at": string | null,"used_at": string | null,"used_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "email": string,"expires_at"?: string,"full_name": string,"id"?: string,"invited_at"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"used_at"?: string | null,"used_by"?: string | null
                  }
                  Update: {
                    "email"?: string,"expires_at"?: string,"full_name"?: string,"id"?: string,"invited_at"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"used_at"?: string | null,"used_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "manager_invites_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "manager_invites_used_by_fkey"
      columns: ["used_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"meetings": {
                  Row: {
                    "cancel_reason": string | null,"created_at": string,"created_by": string | null,"finished_at": string | null,"id": string,"meeting_date": string,"name": string,"notes": string | null,"notes_version": number,"project_id": string,"scheduled_for": string | null,"start_time": string,"status": Database["public"]['Enums']["meeting_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"finished_at"?: string | null,"id"?: string,"meeting_date": string,"name": string,"notes"?: string | null,"notes_version"?: number,"project_id": string,"scheduled_for"?: string | null,"start_time": string,"status"?: Database["public"]['Enums']["meeting_status"]
                  }
                  Update: {
                    "cancel_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"finished_at"?: string | null,"id"?: string,"meeting_date"?: string,"name"?: string,"notes"?: string | null,"notes_version"?: number,"project_id"?: string,"scheduled_for"?: string | null,"start_time"?: string,"status"?: Database["public"]['Enums']["meeting_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "meetings_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "meetings_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"pr_reviews": {
                  Row: {
                    "github_review_id": number,"id": string,"pull_request_id": string,"reviewer_id": number | null,"reviewer_login": string,"state": string,"submitted_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "github_review_id": number,"id"?: string,"pull_request_id": string,"reviewer_id"?: number | null,"reviewer_login": string,"state": string,"submitted_at": string
                  }
                  Update: {
                    "github_review_id"?: number,"id"?: string,"pull_request_id"?: string,"reviewer_id"?: number | null,"reviewer_login"?: string,"state"?: string,"submitted_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pr_reviews_pull_request_id_fkey"
      columns: ["pull_request_id"]
isOneToOne: false
      referencedRelation: "pull_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"decided_at": string | null,"decided_by": string | null,"email": string,"full_name": string | null,"id": string,"left_on": string | null,"organisation": string | null,"request_delivery": string | null,"request_notified_at": string | null,"request_reason": string | null,"role": Database["public"]['Enums']["user_role"],"access_ended_on": string | null,"own_project": string | null
                  }
                  ComputedFields: "access_ended_on" | "own_project"
                  Insert: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"email": string,"full_name"?: string | null,"id": string,"left_on"?: string | null,"organisation"?: string | null,"request_delivery"?: string | null,"request_notified_at"?: string | null,"request_reason"?: string | null,"role"?: Database["public"]['Enums']["user_role"]
                  }
                  Update: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"email"?: string,"full_name"?: string | null,"id"?: string,"left_on"?: string | null,"organisation"?: string | null,"request_delivery"?: string | null,"request_notified_at"?: string | null,"request_reason"?: string | null,"role"?: Database["public"]['Enums']["user_role"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"project_access": {
                  Row: {
                    "granted_at": string,"granted_by": string | null,"level": Database["public"]['Enums']["access_level"],"profile_id": string,"project_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string | null,"level": Database["public"]['Enums']["access_level"],"profile_id": string,"project_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string | null,"level"?: Database["public"]['Enums']["access_level"],"profile_id"?: string,"project_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_access_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_access_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_access_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"project_files": {
                  Row: {
                    "added_by": string | null,"created_at": string,"id": string,"kind": Database["public"]['Enums']["file_kind"],"project_id": string,"purpose": string,"title": string,"updated_at": string,"url": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"created_at"?: string,"id"?: string,"kind": Database["public"]['Enums']["file_kind"],"project_id": string,"purpose": string,"title": string,"updated_at"?: string,"url": string
                  }
                  Update: {
                    "added_by"?: string | null,"created_at"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["file_kind"],"project_id"?: string,"purpose"?: string,"title"?: string,"updated_at"?: string,"url"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_files_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_files_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"project_repositories": {
                  Row: {
                    "created_at": string,"full_name": string,"id": string,"project_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"full_name": string,"id"?: string,"project_id": string
                  }
                  Update: {
                    "created_at"?: string,"full_name"?: string,"id"?: string,"project_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_repositories_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"project_schedules": {
                  Row: {
                    "created_at": string,"created_by": string | null,"effective_from": string,"paused": boolean,"project_id": string,"start_time": string | null,"weekdays": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"effective_from": string,"paused"?: boolean,"project_id": string,"start_time"?: string | null,"weekdays": (number)[]
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"effective_from"?: string,"paused"?: boolean,"project_id"?: string,"start_time"?: string | null,"weekdays"?: (number)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_schedules_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_schedules_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "archived": boolean,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"last_digest_week": string | null,"low_attendance_threshold": number,"name": string,"remind_day_before": boolean,"report_due_weekday": number,"reports_from": string,"share_reports": boolean,"start_date": string | null,"timezone": string,"weekly_reports": boolean,"work_due_days": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"last_digest_week"?: string | null,"low_attendance_threshold"?: number,"name": string,"remind_day_before"?: boolean,"report_due_weekday"?: number,"reports_from"?: string,"share_reports"?: boolean,"start_date"?: string | null,"timezone": string,"weekly_reports"?: boolean,"work_due_days"?: number
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"last_digest_week"?: string | null,"low_attendance_threshold"?: number,"name"?: string,"remind_day_before"?: boolean,"report_due_weekday"?: number,"reports_from"?: string,"share_reports"?: boolean,"start_date"?: string | null,"timezone"?: string,"weekly_reports"?: boolean,"work_due_days"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"pull_requests": {
                  Row: {
                    "additions": number,"author_id": number | null,"author_login": string,"closed_at": string | null,"created_at": string,"deletions": number,"draft": boolean,"files_changed": number,"id": string,"merged_at": string | null,"merged_by_id": number | null,"merged_by_login": string | null,"number": number,"repo": string,"state": string,"title": string,"updated_at": string,"url": string
                  }
                  ComputedFields: never
                  Insert: {
                    "additions": number,"author_id"?: number | null,"author_login": string,"closed_at"?: string | null,"created_at": string,"deletions": number,"draft": boolean,"files_changed": number,"id"?: string,"merged_at"?: string | null,"merged_by_id"?: number | null,"merged_by_login"?: string | null,"number": number,"repo": string,"state": string,"title": string,"updated_at": string,"url": string
                  }
                  Update: {
                    "additions"?: number,"author_id"?: number | null,"author_login"?: string,"closed_at"?: string | null,"created_at"?: string,"deletions"?: number,"draft"?: boolean,"files_changed"?: number,"id"?: string,"merged_at"?: string | null,"merged_by_id"?: number | null,"merged_by_login"?: string | null,"number"?: number,"repo"?: string,"state"?: string,"title"?: string,"updated_at"?: string,"url"?: string
                  }
                  Relationships: [
                    
                  ]
                },"read_markers": {
                  Row: {
                    "item_id": string,"kind": string,"profile_id": string,"read_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "item_id": string,"kind": string,"profile_id"?: string,"read_at"?: string
                  }
                  Update: {
                    "item_id"?: string,"kind"?: string,"profile_id"?: string,"read_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "read_markers_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"report_activity": {
                  Row: {
                    "activity": Json | null,"collected_at": string | null,"report_id": string,"retries": number,"run": string,"started_at": string,"status": Database["public"]['Enums']["activity_status"],"summary": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "activity"?: Json | null,"collected_at"?: string | null,"report_id": string,"retries"?: number,"run"?: string,"started_at"?: string,"status"?: Database["public"]['Enums']["activity_status"],"summary"?: Json | null
                  }
                  Update: {
                    "activity"?: Json | null,"collected_at"?: string | null,"report_id"?: string,"retries"?: number,"run"?: string,"started_at"?: string,"status"?: Database["public"]['Enums']["activity_status"],"summary"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "report_activity_report_id_fkey"
      columns: ["report_id"]
isOneToOne: true
      referencedRelation: "weekly_reports"
      referencedColumns: ["id"]
    }
                  ]
                },"repository_syncs": {
                  Row: {
                    "refreshed_at": string | null,"repo": string,"run": string,"started_at": string,"status": string,"synced_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "refreshed_at"?: string | null,"repo": string,"run"?: string,"started_at"?: string,"status"?: string,"synced_at"?: string | null
                  }
                  Update: {
                    "refreshed_at"?: string | null,"repo"?: string,"run"?: string,"started_at"?: string,"status"?: string,"synced_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"retention_settings": {
                  Row: {
                    "id": boolean,"updated_at": string,"updated_by": string | null,"years": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"years"?: number | null
                  }
                  Update: {
                    "id"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"years"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "retention_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"review_requests": {
                  Row: {
                    "cancelled_at": string | null,"email_status": string,"id": string,"project_id": string,"pull_request_id": string,"requested_at": string,"requester_id": string,"resend_id": string | null,"reviewer_id": string,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"email_status"?: string,"id"?: string,"project_id": string,"pull_request_id": string,"requested_at"?: string,"requester_id": string,"resend_id"?: string | null,"reviewer_id": string,"source"?: string
                  }
                  Update: {
                    "cancelled_at"?: string | null,"email_status"?: string,"id"?: string,"project_id"?: string,"pull_request_id"?: string,"requested_at"?: string,"requester_id"?: string,"resend_id"?: string | null,"reviewer_id"?: string,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "review_requests_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "review_requests_pull_request_id_fkey"
      columns: ["pull_request_id"]
isOneToOne: false
      referencedRelation: "pull_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "review_requests_requester_id_fkey"
      columns: ["requester_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "review_requests_reviewer_id_fkey"
      columns: ["reviewer_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    }
                  ]
                },"sharing_settings": {
                  Row: {
                    "as_busy": boolean,"kind": string,"profile_id": string,"shared_with": (string)[],"sharing": Database["public"]['Enums']["sharing_level"]
                  }
                  ComputedFields: never
                  Insert: {
                    "as_busy"?: boolean,"kind": string,"profile_id"?: string,"shared_with"?: (string)[],"sharing"?: Database["public"]['Enums']["sharing_level"]
                  }
                  Update: {
                    "as_busy"?: boolean,"kind"?: string,"profile_id"?: string,"shared_with"?: (string)[],"sharing"?: Database["public"]['Enums']["sharing_level"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "sharing_settings_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"time_entries": {
                  Row: {
                    "created_at": string,"edited_at": string | null,"ended_at": string | null,"id": string,"kind": string,"label_id": string | null,"manual": boolean,"note": string | null,"profile_id": string,"project_id": string | null,"shared_with": (string)[],"sharing": Database["public"]['Enums']["sharing_level"] | null,"shift_id": string,"started_at": string,"unlocked_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"edited_at"?: string | null,"ended_at"?: string | null,"id"?: string,"kind": string,"label_id"?: string | null,"manual"?: boolean,"note"?: string | null,"profile_id": string,"project_id"?: string | null,"shared_with"?: (string)[],"sharing"?: Database["public"]['Enums']["sharing_level"] | null,"shift_id": string,"started_at": string,"unlocked_until"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"edited_at"?: string | null,"ended_at"?: string | null,"id"?: string,"kind"?: string,"label_id"?: string | null,"manual"?: boolean,"note"?: string | null,"profile_id"?: string,"project_id"?: string | null,"shared_with"?: (string)[],"sharing"?: Database["public"]['Enums']["sharing_level"] | null,"shift_id"?: string,"started_at"?: string,"unlocked_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "time_entries_label_id_profile_id_fkey"
      columns: ["label_id","profile_id"]
isOneToOne: false
      referencedRelation: "time_labels"
      referencedColumns: ["id","profile_id"]
    },{
      foreignKeyName: "time_entries_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "time_entries_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"time_labels": {
                  Row: {
                    "archived": boolean,"created_at": string,"id": string,"name": string,"profile_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"id"?: string,"name": string,"profile_id"?: string
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"id"?: string,"name"?: string,"profile_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "time_labels_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"time_settings": {
                  Row: {
                    "daily_minutes": number | null,"profile_id": string,"timezone": string | null,"weekly_minutes": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "daily_minutes"?: number | null,"profile_id"?: string,"timezone"?: string | null,"weekly_minutes"?: number | null
                  }
                  Update: {
                    "daily_minutes"?: number | null,"profile_id"?: string,"timezone"?: string | null,"weekly_minutes"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "time_settings_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"to_dos": {
                  Row: {
                    "created_at": string,"done": boolean,"done_at": string | null,"due_on": string | null,"id": string,"notes": string | null,"profile_id": string,"project_id": string | null,"shared_with": (string)[],"sharing": Database["public"]['Enums']["sharing_level"] | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"done"?: boolean,"done_at"?: string | null,"due_on"?: string | null,"id"?: string,"notes"?: string | null,"profile_id"?: string,"project_id"?: string | null,"shared_with"?: (string)[],"sharing"?: Database["public"]['Enums']["sharing_level"] | null,"title": string
                  }
                  Update: {
                    "created_at"?: string,"done"?: boolean,"done_at"?: string | null,"due_on"?: string | null,"id"?: string,"notes"?: string | null,"profile_id"?: string,"project_id"?: string | null,"shared_with"?: (string)[],"sharing"?: Database["public"]['Enums']["sharing_level"] | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "to_dos_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "to_dos_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"weekly_reports": {
                  Row: {
                    "blockers": string,"created_at": string,"done": string,"due_on": string | null,"employee_id": string,"id": string,"late": boolean | null,"next_steps": string,"reopened_at": string | null,"status": Database["public"]['Enums']["report_status"],"submitted_at": string | null,"updated_at": string,"week_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blockers"?: string,"created_at"?: string,"done"?: string,"due_on"?: string | null,"employee_id": string,"id"?: string,"late"?: boolean | null,"next_steps"?: string,"reopened_at"?: string | null,"status"?: Database["public"]['Enums']["report_status"],"submitted_at"?: string | null,"updated_at"?: string,"week_start": string
                  }
                  Update: {
                    "blockers"?: string,"created_at"?: string,"done"?: string,"due_on"?: string | null,"employee_id"?: string,"id"?: string,"late"?: boolean | null,"next_steps"?: string,"reopened_at"?: string | null,"status"?: Database["public"]['Enums']["report_status"],"submitted_at"?: string | null,"updated_at"?: string,"week_start"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "weekly_reports_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    }
                  ]
                },"work_item_events": {
                  Row: {
                    "actor_id": string | null,"assignee_id": string | null,"created_at": string,"id": string,"item_id": string,"kind": string,"note": string | null,"state": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"assignee_id"?: string | null,"created_at"?: string,"id"?: string,"item_id": string,"kind": string,"note"?: string | null,"state"?: string | null
                  }
                  Update: {
                    "actor_id"?: string | null,"assignee_id"?: string | null,"created_at"?: string,"id"?: string,"item_id"?: string,"kind"?: string,"note"?: string | null,"state"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "work_item_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_item_events_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_item_events_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "work_items"
      referencedColumns: ["id"]
    }
                  ]
                },"work_items": {
                  Row: {
                    "assignee_id": string,"blocker_id": string | null,"closed_at": string | null,"created_at": string,"created_by": string,"decline_reason": string | null,"details": string | null,"due_on": string,"id": string,"project_id": string,"state": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assignee_id": string,"blocker_id"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by": string,"decline_reason"?: string | null,"details"?: string | null,"due_on": string,"id"?: string,"project_id": string,"state"?: string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "assignee_id"?: string,"blocker_id"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string,"decline_reason"?: string | null,"details"?: string | null,"due_on"?: string,"id"?: string,"project_id"?: string,"state"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "work_items_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_items_blocker_id_fkey"
      columns: ["blocker_id"]
isOneToOne: false
      referencedRelation: "blockers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_items_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_items_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_knowledge_answer":
{ Args: { "p_answer_id": string }; Returns: undefined
                           },
"access_ended_on":
{ Args: { "p": Omit<Database["public"]['Tables']["profiles"]['Row'], Database["public"]['Tables']["profiles"]['ComputedFields']> }; Returns: string
                           },
"add_work_update":
{ Args: { "p_item_id": string,"p_note": string }; Returns: undefined
                           },
"answer_forgotten_clock":
{ Args: { "p_stopped": string }; Returns: undefined
                           },
"answer_knowledge_question":
{ Args: { "p_body": string,"p_question_id": string }; Returns: string
                           },
"app_emails":
{ Args: { "p_project_id": string }; Returns: Json
                           },
"approve_employee_request":
{ Args: { "p_employee_id"?: string,"p_full_name": string,"p_profile_id": string,"p_project_id": string,"p_start_date"?: string }; Returns: string
                           },
"ask_knowledge_question":
{ Args: { "p_body": string,"p_page_id": string }; Returns: string
                           },
"assignable_people":
{ Args: { "p_project_id": string }; Returns: Json
                           },
"attendance_report":
{ Args: { "p_employee_id"?: string,"p_from"?: string,"p_include_notes"?: boolean,"p_period"?: string,"p_project_id"?: string,"p_to"?: string }; Returns: Json
                           },
"attention_panel_opened":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"begin_activity":
{ Args: { "p_report_id": string,"p_retry": boolean }; Returns: Json
                           },
"begin_pull_refresh":
{ Args: { "p_by_button": boolean,"p_repo": string }; Returns: Json
                           },
"begin_pull_sync":
{ Args: { "p_force": boolean,"p_repo": string }; Returns: Json
                           },
"begin_team_email":
{ Args: { "p_employee_ids": (string)[],"p_project_id": string,"p_sender_id": string,"p_subject": string }; Returns: Json
                           },
"blocker":
{ Args: { "p_blocker_id": string }; Returns: Json
                           },
"calendar_feed":
{ Args: { "p_token": string }; Returns: Json
                           },
"calendar_link":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"can_delete_employee":
{ Args: { "p_employee_id": string }; Returns: boolean
                           },
"cancel_work_item":
{ Args: { "p_item_id": string,"p_note"?: string }; Returns: undefined
                           },
"catch_up":
{ Args: { "p_from"?: string,"p_to"?: string }; Returns: Json
                           },
"change_manager_invite":
{ Args: { "p_access": Json,"p_invite_id": string }; Returns: undefined
                           },
"claim_email":
{ Args: { "p_now"?: string,"p_report_id"?: string }; Returns: Json
                           },
"claim_feedback_email":
{ Args: { "p_feedback_id": string }; Returns: string
                           },
"claim_github_reminders":
{ Args: { "p_project_id": string }; Returns: Json
                           },
"claim_knowledge_emails":
{ Args: { "p_page_id": string }; Returns: Json
                           },
"claim_request_notification":
{ Args: Record<PropertyKey, never>; Returns: {
              "recipient": string,"requester_email": string,"requester_name": string
            }[]
                           },
"claim_sign_in_email":
{ Args: { "p_employee_id": string }; Returns: Json
                           },
"clock_in":
{ Args: { "p_label_id"?: string,"p_project_id"?: string }; Returns: undefined
                           },
"clock_out":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"confirm_knowledge_page":
{ Args: { "p_page_id": string }; Returns: undefined
                           },
"connect_github":
{ Args: { "p_github_user_id": number,"p_login": string,"p_profile_id": string }; Returns: undefined
                           },
"create_knowledge_page":
{ Args: { "p_body": string,"p_project_id": string,"p_section_id": string,"p_title": string }; Returns: string
                           },
"create_work_item":
{ Args: { "p_assignee_id": string,"p_details": string,"p_due_on"?: string,"p_project_id": string,"p_title": string }; Returns: string
                           },
"decide_access":
{ Args: { "p_decision": Database["public"]['Enums']["access_decision"],"p_profile_id": string }; Returns: Database["public"]['Enums']["user_role"]
                           },
"delete_time":
{ Args: { "p_entry_id": string }; Returns: undefined
                           },
"digest_content":
{ Args: { "p_now"?: string,"p_project_id": string,"p_week_start": string }; Returns: Json
                           },
"disconnect_github":
{ Args: { "p_employee_id": string }; Returns: undefined
                           },
"dismiss_tip":
{ Args: { "p_tip": string }; Returns: undefined
                           },
"edit_knowledge_page":
{ Args: { "p_answer"?: string,"p_base"?: number,"p_body": string,"p_change": string,"p_note"?: string,"p_page_id": string,"p_title": string }; Returns: number
                           },
"email_list":
{ Args: { "p_conversation_id"?: string,"p_employee_id"?: string }; Returns: Json
                           },
"email_review_requests":
{ Args: { "p_profile_id": string,"p_request_ids": (string)[] }; Returns: Json
                           },
"emails_left_today":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"employee_github":
{ Args: { "p_employee_id": string }; Returns: string
                           },
"employee_sign_in":
{ Args: { "p_employee_id": string }; Returns: string
                           },
"end_break":
{ Args: { "p_label_id"?: string,"p_project_id"?: string }; Returns: undefined
                           },
"erase_former_employee":
{ Args: { "p_confirm": string,"p_employee_id": string }; Returns: undefined
                           },
"escalate_work_items":
{ Args: { "p_email"?: boolean }; Returns: Json
                           },
"feedback_badges":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"feedback_inbox":
{ Args: { "p_from"?: string,"p_impact"?: string,"p_kind"?: string,"p_search"?: string,"p_sender"?: string,"p_status"?: string,"p_to"?: string }; Returns: Json
                           },
"feedback_owner_name":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"feedback_senders":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"finish_leavers":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"former_employees":
{ Args: { "p_project_id"?: string }; Returns: Json
                           },
"github_accounts_linked":
{ Args: { "p_ids": (number)[],"p_project_id": string }; Returns: (number)[]
                           },
"github_not_connected":
{ Args: { "p_project_id": string }; Returns: Json
                           },
"hide_todo":
{ Args: { "p_key": string }; Returns: undefined
                           },
"hold_email":
{ Args: { "p_recipient_id": string }; Returns: undefined
                           },
"invite_manager":
{ Args: { "p_access": Json,"p_confirm"?: boolean,"p_email": string,"p_email_them"?: boolean,"p_full_name": string }; Returns: Json
                           },
"knowledge_draft":
{ Args: { "p_draft_id": string }; Returns: Json
                           },
"knowledge_history":
{ Args: { "p_page_id": string }; Returns: Json
                           },
"knowledge_home":
{ Args: { "p_search"?: string }; Returns: Json
                           },
"knowledge_page":
{ Args: { "p_page_id": string }; Returns: Json
                           },
"knowledge_readers":
{ Args: { "p_page_id": string }; Returns: Json
                           },
"knowledge_scopes":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"knowledge_to_review":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"knowledge_version":
{ Args: { "p_number": number,"p_page_id": string }; Returns: Json
                           },
"leaver_summary":
{ Args: { "p_employee_id": string }; Returns: Json
                           },
"leaver_work":
{ Args: { "p_employee_id": string }; Returns: Json
                           },
"log_sent_email":
{ Args: { "p_answers": (string)[],"p_attachment_names": (string)[],"p_from": string,"p_message_id": string,"p_received_id": string,"p_subject": string,"p_to": (string)[] }; Returns: number
                           },
"make_admin":
{ Args: { "p_employee_id": string }; Returns: undefined
                           },
"make_employee":
{ Args: { "p_employee_id"?: string,"p_full_name": string,"p_level"?: Database["public"]['Enums']["access_level"],"p_profile_id": string,"p_project_id": string,"p_start_date"?: string }; Returns: string
                           },
"manage_all_projects":
{ Args: { "p_profile_id": string }; Returns: undefined
                           },
"mark_as_left":
{ Args: { "p_employee_id": string,"p_last_day": string,"p_note"?: string }; Returns: undefined
                           },
"mark_caught_up":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"mark_everyone_attended":
{ Args: { "p_meeting_id": string }; Returns: number
                           },
"mark_manager_as_left":
{ Args: { "p_last_day": string,"p_note"?: string,"p_profile_id": string }; Returns: undefined
                           },
"mark_read":
{ Args: { "p_ids": (string)[],"p_kind": string }; Returns: undefined
                           },
"meeting_checklist":
{ Args: { "p_meeting_id": string }; Returns: Json
                           },
"morning_summaries":
{ Args: { "p_github"?: boolean,"p_now"?: string }; Returns: {
              "email": string,"name": string,"profile_id": string,"todo": Json
            }[]
                           },
"move_employee":
{ Args: { "p_date"?: string,"p_employee_id": string,"p_project_id": string }; Returns: string
                           },
"move_knowledge_page":
{ Args: { "p_page_id": string,"p_step": number }; Returns: undefined
                           },
"move_knowledge_section":
{ Args: { "p_section_id": string,"p_step": number }; Returns: undefined
                           },
"my_account":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_attendance":
{ Args: { "p_from"?: string,"p_period"?: string,"p_to"?: string }; Returns: Json
                           },
"my_attention":
{ Args: { "p_github"?: boolean }; Returns: Json
                           },
"my_clock":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_feedback":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_github":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_knowledge_drafts":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_project":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_records":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"my_register":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_report_weeks":
{ Args: Record<PropertyKey, never>; Returns: {
              "due_on": string,"late": boolean,"project_name": string,"report_id": string,"status": string,"week_start": string
            }[]
                           },
"my_review_options":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_reviews":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_time":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"my_to_dos":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_waiting_review_requests":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_work":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_work_projects":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"new_calendar_link":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"open_feedback":
{ Args: { "p_feedback_id": string }; Returns: Json
                           },
"own_project":
{ Args: { "p": Omit<Database["public"]['Tables']["profiles"]['Row'], Database["public"]['Tables']["profiles"]['ComputedFields']> }; Returns: string
                           },
"people_to_share_with":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string,"name": string
            }[]
                           },
"project_conversations":
{ Args: { "p_project_id": string }; Returns: Json
                           },
"project_file_list":
{ Args: { "p_project_id"?: string }; Returns: {
              "added_by_name": string,"can_edit": boolean,"created_at": string,"id": string,"kind": Database["public"]['Enums']["file_kind"],"purpose": string,"title": string,"url": string
            }[]
                           },
"project_meetings":
{ Args: { "p_limit"?: number,"p_project_id": string }; Returns: Json
                           },
"project_people":
{ Args: { "p_project_id": string }; Returns: {
              "full_name": string,"id": string,"left_on": string,"moved_to": string,"status": Database["public"]['Enums']["employee_status"]
            }[]
                           },
"project_pull_requests":
{ Args: { "p_from"?: string,"p_period": string,"p_project_id": string,"p_to"?: string }; Returns: Json
                           },
"project_register":
{ Args: { "p_limit"?: number,"p_project_id": string }; Returns: Json
                           },
"project_reviews":
{ Args: { "p_from"?: string,"p_period": string,"p_project_id": string,"p_to"?: string }; Returns: Json
                           },
"project_time":
{ Args: { "p_from": string,"p_project_id"?: string,"p_to": string }; Returns: Json
                           },
"project_time_entries":
{ Args: { "p_from": string,"p_person_id"?: string,"p_project_id"?: string,"p_to": string }; Returns: Json
                           },
"project_work":
{ Args: { "p_from"?: string,"p_project_id": string,"p_to"?: string }; Returns: Json
                           },
"projects_overview":
{ Args: { "p_archived"?: boolean,"p_project_id"?: string }; Returns: Json
                           },
"projects_to_join":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string,"name": string
            }[]
                           },
"queue_report_emails":
{ Args: { "p_now"?: string }; Returns: number
                           },
"queue_submission_emails":
{ Args: { "p_report_id": string }; Returns: number
                           },
"raise_blocker":
{ Args: { "p_item_id"?: string,"p_project_id": string,"p_unblocker_id"?: string,"p_what": string,"p_why": string }; Returns: string
                           },
"reassign_work_item":
{ Args: { "p_assignee_id": string,"p_item_id": string,"p_note"?: string }; Returns: undefined
                           },
"receive_answer":
{ Args: { "p_answers": (string)[],"p_attachment_names": (string)[],"p_from": string,"p_message_id": string,"p_problem"?: string,"p_received_id": string,"p_subject": string,"p_token": string }; Returns: Json
                           },
"receive_reply":
{ Args: { "p_attachment_names": (string)[],"p_from": string,"p_message_id": string,"p_received_id": string,"p_subject": string,"p_token": string }; Returns: Json
                           },
"record_delivery":
{ Args: { "p_message_id"?: string,"p_recipient_id": string,"p_resend_id"?: string,"p_status": string }; Returns: undefined
                           },
"reject_employee_request":
{ Args: { "p_profile_id": string,"p_reason"?: string }; Returns: undefined
                           },
"release_held_email":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"renew_manager_invite":
{ Args: { "p_email_them"?: boolean,"p_invite_id": string }; Returns: boolean
                           },
"reopen_blocker":
{ Args: { "p_blocker_id": string,"p_note": string }; Returns: undefined
                           },
"reopen_report":
{ Args: { "p_report_id": string }; Returns: undefined
                           },
"reply_address_owner":
{ Args: { "p_token": string }; Returns: string
                           },
"reply_feedback":
{ Args: { "p_feedback_id": string,"p_note": string }; Returns: undefined
                           },
"report_minutes":
{ Args: { "p_employee_id": string,"p_week": string }; Returns: number
                           },
"repositories_to_sync":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"request_review":
{ Args: { "p_pull_request_id": string,"p_reviewer_ids": (string)[] }; Returns: Json
                           },
"resolve_blocker":
{ Args: { "p_blocker_id": string,"p_note": string }; Returns: undefined
                           },
"restore_knowledge_version":
{ Args: { "p_change": string,"p_number": number,"p_page_id": string }; Returns: number
                           },
"restore_leaver":
{ Args: { "p_employee_id": string }; Returns: undefined
                           },
"restore_manager":
{ Args: { "p_profile_id": string }; Returns: undefined
                           },
"review_knowledge_draft":
{ Args: { "p_anyway"?: boolean,"p_change"?: string,"p_decision": string,"p_draft_id": string,"p_note"?: string }; Returns: string
                           },
"revoke_manager_invite":
{ Args: { "p_invite_id": string }; Returns: undefined
                           },
"save_attention_settings":
{ Args: { "p_morning_email": boolean,"p_show_tips": boolean }; Returns: undefined
                           },
"save_event":
{ Args: { "p_all_day": boolean,"p_as_busy"?: boolean,"p_end": string,"p_id"?: string,"p_location"?: string,"p_notes"?: string,"p_people"?: (string)[],"p_project_id"?: string,"p_sharing"?: Database["public"]['Enums']["sharing_level"],"p_start": string,"p_title": string }; Returns: string
                           },
"save_knowledge_draft":
{ Args: { "p_body": string,"p_draft_id": string,"p_note": string,"p_page_id": string,"p_project_id": string,"p_section_id": string,"p_title": string }; Returns: string
                           },
"save_knowledge_section":
{ Args: { "p_section_id": string,"p_title": string }; Returns: string
                           },
"save_meeting_notes":
{ Args: { "p_meeting_id": string,"p_notes": string,"p_version": number }; Returns: number
                           },
"save_my_report":
{ Args: { "p_blockers": string,"p_done": string,"p_next_steps": string,"p_submit"?: boolean,"p_week_start": string }; Returns: string
                           },
"save_project":
{ Args: { "p_description"?: string,"p_id"?: string,"p_name": string,"p_remind_day_before"?: boolean,"p_report_due_weekday"?: number,"p_share_reports"?: boolean,"p_start_date"?: string,"p_start_time"?: string,"p_threshold": number,"p_timezone": string,"p_weekdays": (number)[],"p_weekly_reports"?: boolean }; Returns: string
                           },
"save_pull_requests":
{ Args: { "p_pulls": Json,"p_run": string }; Returns: undefined
                           },
"save_scheduled_meeting":
{ Args: { "p_cancel_reason"?: string,"p_date": string,"p_project_id": string }; Returns: string
                           },
"save_time":
{ Args: { "p_entries": Json }; Returns: undefined
                           },
"send_feedback":
{ Args: { "p_app_version": string,"p_browser": string,"p_details": string,"p_impact": string,"p_kind": string,"p_page": string,"p_screenshot"?: string,"p_time_zone": string,"p_title": string }; Returns: string
                           },
"set_attended":
{ Args: { "p_attended": boolean,"p_employee_id": string,"p_meeting_id": string }; Returns: undefined
                           },
"set_clock_note":
{ Args: { "p_note": string }; Returns: undefined
                           },
"set_feedback_status":
{ Args: { "p_feedback_id": string,"p_fixed_in"?: string,"p_reason"?: string,"p_status": string }; Returns: undefined
                           },
"set_knowledge_page_archived":
{ Args: { "p_archived": boolean,"p_page_id": string }; Returns: undefined
                           },
"set_knowledge_required":
{ Args: { "p_page_id": string,"p_project_id"?: string,"p_required": string }; Returns: undefined
                           },
"set_knowledge_section_archived":
{ Args: { "p_archived": boolean,"p_section_id": string }; Returns: undefined
                           },
"set_my_name":
{ Args: { "p_full_name": string }; Returns: undefined
                           },
"set_project_access":
{ Args: { "p_level"?: Database["public"]['Enums']["access_level"],"p_profile_id": string,"p_project_id": string }; Returns: undefined
                           },
"set_retention":
{ Args: { "p_years": number }; Returns: undefined
                           },
"set_work_due_days":
{ Args: { "p_days": number,"p_project_id": string }; Returns: undefined
                           },
"set_work_state":
{ Args: { "p_item_id": string,"p_note"?: string,"p_state": string }; Returns: undefined
                           },
"share_time":
{ Args: { "p_entry_id": string,"p_people"?: (string)[],"p_sharing"?: Database["public"]['Enums']["sharing_level"] }; Returns: undefined
                           },
"shared_time":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"shared_to_dos":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"signed_in":
{ Args: { "p": Omit<Database["public"]['Tables']["employees"]['Row'], Database["public"]['Tables']["employees"]['ComputedFields']> }; Returns: boolean
                           },
"start_break":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"stop_calendar_link":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"stop_pull_sync":
{ Args: { "p_run": string,"p_status": string }; Returns: undefined
                           },
"submit_access_request":
{ Args: { "p_full_name": string,"p_organisation": string,"p_reason": string }; Returns: undefined
                           },
"submit_employee_request":
{ Args: { "p_employee_id"?: string,"p_full_name": string,"p_project_id": string }; Returns: undefined
                           },
"submit_knowledge_draft":
{ Args: { "p_draft_id": string }; Returns: undefined
                           },
"switch_work":
{ Args: { "p_label_id"?: string,"p_project_id"?: string }; Returns: undefined
                           },
"take_blocker":
{ Args: { "p_blocker_id": string }; Returns: string
                           },
"team_report_author":
{ Args: { "p_report_id": string }; Returns: string
                           },
"team_reports":
{ Args: Record<PropertyKey, never>; Returns: {
              "full_name": string,"late": boolean,"report_id": string,"submitted_at": string,"week_start": string
            }[]
                           },
"timeline":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"today_meetings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"unclaim_review_emails":
{ Args: { "p_request_ids": (string)[] }; Returns: undefined
                           },
"unlock_time":
{ Args: { "p_entry_id": string }; Returns: undefined
                           },
"unread_items":
{ Args: { "p_ids": (string)[],"p_kind": string }; Returns: (string)[]
                           },
"weekly_report_grid":
{ Args: { "p_from"?: string,"p_period"?: string,"p_project_id"?: string,"p_to"?: string }; Returns: Json
                           },
"work_history":
{ Args: { "p_from"?: string,"p_person"?: string,"p_project_id": string,"p_state"?: string,"p_to"?: string }; Returns: Json
                           },
"work_item":
{ Args: { "p_item_id": string }; Returns: Json
                           },
"work_people":
{ Args: { "p_project_id": string }; Returns: Json
                           }
          }
          Enums: {
            "access_decision": "approve"|"reject"|"revoke"|"restore","access_level": "view"|"manage","activity_status": "collecting"|"collected"|"failed","email_kind": "digest"|"reminder"|"submission","email_status": "queued"|"sending"|"sent"|"failed"|"skipped","employee_request_status": "open"|"rejected","employee_status": "active"|"archived","file_kind": "spec"|"design"|"meeting_notes"|"data"|"contract"|"other","meeting_status": "held"|"cancelled","report_status": "draft"|"submitted"|"reopened","sharing_level": "private"|"team"|"people"|"everyone","user_role": "super_admin"|"admin"|"pending"|"rejected"|"revoked"|"employee"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "access_decision": ["approve", "reject", "revoke", "restore"],"access_level": ["view", "manage"],"activity_status": ["collecting", "collected", "failed"],"email_kind": ["digest", "reminder", "submission"],"email_status": ["queued", "sending", "sent", "failed", "skipped"],"employee_request_status": ["open", "rejected"],"employee_status": ["active", "archived"],"file_kind": ["spec", "design", "meeting_notes", "data", "contract", "other"],"meeting_status": ["held", "cancelled"],"report_status": ["draft", "submitted", "reopened"],"sharing_level": ["private", "team", "people", "everyone"],"user_role": ["super_admin", "admin", "pending", "rejected", "revoked", "employee"]
          }
        }
} as const
