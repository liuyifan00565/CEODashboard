--
-- PostgreSQL database dump
--

\restrict HcdrUSBMIONpVAfm7N44S1QP0NbwCJ3INeUslxY3hvFl0YuQtmfgvOYE5mqYlTD

-- Dumped from database version 17.10 (Debian 17.10-1.pgdg12+1)
-- Dumped by pg_dump version 17.10 (Debian 17.10-1.pgdg12+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

ALTER TABLE IF EXISTS ONLY public.fact_revenue_monthly_override DROP CONSTRAINT IF EXISTS fk_revenue_override_department;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_monthly_override DROP CONSTRAINT IF EXISTS fk_revenue_override_channel;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_channel_monthly DROP CONSTRAINT IF EXISTS fk_revenue_monthly_channel_id;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial DROP CONSTRAINT IF EXISTS fk_presale_trial_version;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial DROP CONSTRAINT IF EXISTS fk_presale_trial_purchased_version;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial DROP CONSTRAINT IF EXISTS fk_presale_trial_owner;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial DROP CONSTRAINT IF EXISTS fk_presale_trial_channel;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_extension DROP CONSTRAINT IF EXISTS fk_presale_extension_trial;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_behavior DROP CONSTRAINT IF EXISTS fk_presale_behavior_trial;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_assignment DROP CONSTRAINT IF EXISTS fk_presale_assignment_trial;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_assignment DROP CONSTRAINT IF EXISTS fk_presale_assignment_staff;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_assignment DROP CONSTRAINT IF EXISTS fk_presale_assignment_channel;
ALTER TABLE IF EXISTS ONLY public.fact_version_sales_daily DROP CONSTRAINT IF EXISTS fk_fact_version_sales_daily_version_id;
ALTER TABLE IF EXISTS ONLY public.fact_version_sales_daily DROP CONSTRAINT IF EXISTS fk_fact_version_sales_daily_channel_id;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_order DROP CONSTRAINT IF EXISTS fk_fact_revenue_order_version_id;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_order DROP CONSTRAINT IF EXISTS fk_fact_revenue_order_staff_id;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_order DROP CONSTRAINT IF EXISTS fk_fact_revenue_order_department_id;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_order DROP CONSTRAINT IF EXISTS fk_fact_revenue_order_customer;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_order DROP CONSTRAINT IF EXISTS fk_fact_revenue_order_channel_source_id;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_order DROP CONSTRAINT IF EXISTS fk_fact_revenue_order_channel_id;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_daily DROP CONSTRAINT IF EXISTS fk_fact_revenue_daily_version_id;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_daily DROP CONSTRAINT IF EXISTS fk_fact_revenue_daily_staff_id;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_daily DROP CONSTRAINT IF EXISTS fk_fact_revenue_daily_department_id;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_daily DROP CONSTRAINT IF EXISTS fk_fact_revenue_daily_channel_id;
ALTER TABLE IF EXISTS ONLY public.fact_renewal_daily DROP CONSTRAINT IF EXISTS fk_fact_renewal_daily_version_id;
ALTER TABLE IF EXISTS ONLY public.fact_renewal_daily DROP CONSTRAINT IF EXISTS fk_fact_renewal_daily_channel_id;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial DROP CONSTRAINT IF EXISTS fk_fact_presale_trial_customer;
ALTER TABLE IF EXISTS ONLY public.fact_opening_account_daily DROP CONSTRAINT IF EXISTS fk_fact_opening_account_daily_staff_id;
ALTER TABLE IF EXISTS ONLY public.fact_opening_account_daily DROP CONSTRAINT IF EXISTS fk_fact_opening_account_daily_channel_id;
ALTER TABLE IF EXISTS ONLY public.fact_delivery_order DROP CONSTRAINT IF EXISTS fk_fact_delivery_order_engineer_id;
ALTER TABLE IF EXISTS ONLY public.fact_customer_refund DROP CONSTRAINT IF EXISTS fk_fact_customer_refund_customer;
ALTER TABLE IF EXISTS ONLY public.dim_user DROP CONSTRAINT IF EXISTS fk_dim_user_staff;
ALTER TABLE IF EXISTS ONLY public.dim_user DROP CONSTRAINT IF EXISTS fk_dim_user_role;
ALTER TABLE IF EXISTS ONLY public.dim_staff DROP CONSTRAINT IF EXISTS fk_dim_staff_department_id;
ALTER TABLE IF EXISTS ONLY public.dim_department DROP CONSTRAINT IF EXISTS fk_dim_department_parent_id;
ALTER TABLE IF EXISTS ONLY public.dim_customer_alias DROP CONSTRAINT IF EXISTS fk_dim_customer_alias_customer;
ALTER TABLE IF EXISTS ONLY public.dim_channel_source DROP CONSTRAINT IF EXISTS fk_dim_channel_source_channel_id;
ALTER TABLE IF EXISTS ONLY public.dim_channel DROP CONSTRAINT IF EXISTS fk_dim_channel_parent_id;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_request DROP CONSTRAINT IF EXISTS fk_daily_request_actor;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_set DROP CONSTRAINT IF EXISTS fk_daily_change_set_superseded_actor;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_set DROP CONSTRAINT IF EXISTS fk_daily_change_set_actor;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_item DROP CONSTRAINT IF EXISTS fk_daily_change_item_superseded_actor;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_item DROP CONSTRAINT IF EXISTS fk_daily_change_item_set;
ALTER TABLE IF EXISTS ONLY public.fact_customer_refund DROP CONSTRAINT IF EXISTS fk_customer_refund_sales_staff;
ALTER TABLE IF EXISTS ONLY public.biz_target_monthly DROP CONSTRAINT IF EXISTS fk_biz_target_monthly_version_id;
ALTER TABLE IF EXISTS ONLY public.biz_target_monthly DROP CONSTRAINT IF EXISTS fk_biz_target_monthly_staff_id;
ALTER TABLE IF EXISTS ONLY public.biz_target_monthly DROP CONSTRAINT IF EXISTS fk_biz_target_monthly_department_id;
ALTER TABLE IF EXISTS ONLY public.biz_target_monthly DROP CONSTRAINT IF EXISTS fk_biz_target_monthly_channel_id;
ALTER TABLE IF EXISTS ONLY public.biz_channel_cost_monthly DROP CONSTRAINT IF EXISTS fk_biz_channel_cost_monthly_channel_id;
ALTER TABLE IF EXISTS ONLY public.admin_audit_log DROP CONSTRAINT IF EXISTS fk_admin_audit_target;
ALTER TABLE IF EXISTS ONLY public.admin_audit_log DROP CONSTRAINT IF EXISTS fk_admin_audit_actor;
DROP TRIGGER IF EXISTS trg_fact_revenue_order_updated_at ON public.fact_revenue_order;
DROP TRIGGER IF EXISTS trg_fact_revenue_monthly_override_updated_at ON public.fact_revenue_monthly_override;
DROP TRIGGER IF EXISTS trg_fact_revenue_channel_monthly_updated_at ON public.fact_revenue_channel_monthly;
DROP TRIGGER IF EXISTS trg_fact_presale_trial_updated_at ON public.fact_presale_trial;
DROP TRIGGER IF EXISTS trg_fact_customer_refund_updated_at ON public.fact_customer_refund;
DROP TRIGGER IF EXISTS trg_dim_user_updated_at ON public.dim_user;
DROP TRIGGER IF EXISTS trg_dim_role_updated_at ON public.dim_role;
DROP TRIGGER IF EXISTS trg_dim_customer_updated_at ON public.dim_customer;
DROP TRIGGER IF EXISTS trg_business_daily_record_head_updated_at ON public.business_daily_record_head;
DROP TRIGGER IF EXISTS trg_business_daily_dataset_state_updated_at ON public.business_daily_dataset_state;
DROP TRIGGER IF EXISTS trg_business_daily_change_request_updated_at ON public.business_daily_change_request;
DROP INDEX IF EXISTS public.user_session_idx_user_session_user;
DROP INDEX IF EXISTS public.import_batch_idx_created_at;
DROP INDEX IF EXISTS public.fact_version_sales_daily_uq_business_key;
DROP INDEX IF EXISTS public.fact_version_sales_daily_idx_version_id;
DROP INDEX IF EXISTS public.fact_version_sales_daily_idx_stat_date;
DROP INDEX IF EXISTS public.fact_version_sales_daily_idx_channel_id;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_version;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_staff;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_ownership;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_no;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_month;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_department;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_date;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_customer;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_channel_source;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_channel;
DROP INDEX IF EXISTS public.fact_revenue_order_idx_revenue_order_batch;
DROP INDEX IF EXISTS public.fact_revenue_monthly_override_idx_revenue_override_channel;
DROP INDEX IF EXISTS public.fact_revenue_monthly_override_fk_revenue_override_department;
DROP INDEX IF EXISTS public.fact_revenue_daily_uq_fact_revenue_daily_business_key;
DROP INDEX IF EXISTS public.fact_revenue_daily_idx_version_id;
DROP INDEX IF EXISTS public.fact_revenue_daily_idx_stat_date;
DROP INDEX IF EXISTS public.fact_revenue_daily_idx_staff_id;
DROP INDEX IF EXISTS public.fact_revenue_daily_idx_revenue_daily_ownership;
DROP INDEX IF EXISTS public.fact_revenue_daily_idx_revenue_daily_manual_lookup;
DROP INDEX IF EXISTS public.fact_revenue_daily_idx_revenue_daily_department;
DROP INDEX IF EXISTS public.fact_revenue_daily_idx_channel_id;
DROP INDEX IF EXISTS public.fact_revenue_channel_monthly_idx_revenue_monthly_month_level;
DROP INDEX IF EXISTS public.fact_revenue_channel_monthly_idx_revenue_monthly_channel;
DROP INDEX IF EXISTS public.fact_revenue_channel_monthly_idx_revenue_monthly_batch;
DROP INDEX IF EXISTS public.fact_renewal_daily_uq_fact_renewal_daily_business_key;
DROP INDEX IF EXISTS public.fact_renewal_daily_idx_version_id;
DROP INDEX IF EXISTS public.fact_renewal_daily_idx_stat_date;
DROP INDEX IF EXISTS public.fact_renewal_daily_idx_channel_id;
DROP INDEX IF EXISTS public.fact_presale_trial_idx_presale_trial_status_expiry;
DROP INDEX IF EXISTS public.fact_presale_trial_idx_presale_trial_start;
DROP INDEX IF EXISTS public.fact_presale_trial_idx_presale_trial_purchased_version;
DROP INDEX IF EXISTS public.fact_presale_trial_idx_presale_trial_owner_status;
DROP INDEX IF EXISTS public.fact_presale_trial_idx_presale_trial_deal;
DROP INDEX IF EXISTS public.fact_presale_trial_idx_presale_trial_customer_id;
DROP INDEX IF EXISTS public.fact_presale_trial_idx_presale_trial_customer;
DROP INDEX IF EXISTS public.fact_presale_trial_idx_presale_trial_channel_start;
DROP INDEX IF EXISTS public.fact_presale_trial_fk_presale_trial_version;
DROP INDEX IF EXISTS public.fact_presale_trial_extension_idx_presale_extension_trial_time;
DROP INDEX IF EXISTS public.fact_presale_trial_behavior_idx_presale_behavior_time_trial;
DROP INDEX IF EXISTS public.fact_presale_trial_assignment_idx_presale_assignment_staff_time;
DROP INDEX IF EXISTS public.fact_presale_trial_assignment_idx_channel_time;
DROP INDEX IF EXISTS public.fact_opening_account_daily_uq_fact_opening_daily_business_key;
DROP INDEX IF EXISTS public.fact_opening_account_daily_idx_stat_date;
DROP INDEX IF EXISTS public.fact_opening_account_daily_idx_staff_id;
DROP INDEX IF EXISTS public.fact_opening_account_daily_idx_channel_id;
DROP INDEX IF EXISTS public.fact_delivery_order_idx_engineer_id;
DROP INDEX IF EXISTS public.fact_customer_refund_idx_customer_refund_sales;
DROP INDEX IF EXISTS public.fact_customer_refund_idx_customer_refund_name;
DROP INDEX IF EXISTS public.fact_customer_refund_idx_customer_refund_date;
DROP INDEX IF EXISTS public.fact_customer_refund_idx_customer_refund_customer;
DROP INDEX IF EXISTS public.fact_compute_usage_range_period_idx_synced_at;
DROP INDEX IF EXISTS public.fact_compute_usage_daily_idx_synced_at;
DROP INDEX IF EXISTS public.fact_compute_usage_daily_idx_stat_date;
DROP INDEX IF EXISTS public.fact_compute_platform_period_idx_synced_at;
DROP INDEX IF EXISTS public.fact_compute_level_deduct_period_idx_synced_at;
DROP INDEX IF EXISTS public.fact_compute_level_deduct_period_idx_level;
DROP INDEX IF EXISTS public.fact_compute_customer_summary_period_idx_synced_at;
DROP INDEX IF EXISTS public.fact_compute_customer_snapshot_idx_snapshot_date_deduct;
DROP INDEX IF EXISTS public.fact_compute_customer_snapshot_idx_sales_manager;
DROP INDEX IF EXISTS public.fact_compute_customer_snapshot_idx_level;
DROP INDEX IF EXISTS public.fact_compute_customer_snapshot_idx_customer_manager;
DROP INDEX IF EXISTS public.dim_user_fk_dim_user_role;
DROP INDEX IF EXISTS public.dim_staff_idx_staff_code;
DROP INDEX IF EXISTS public.dim_staff_idx_external_bi_user_id;
DROP INDEX IF EXISTS public.dim_staff_idx_department_id;
DROP INDEX IF EXISTS public.dim_staff_idx_channel_key;
DROP INDEX IF EXISTS public.dim_product_version_idx_version_key;
DROP INDEX IF EXISTS public.dim_department_idx_parent_id;
DROP INDEX IF EXISTS public.dim_department_idx_department_code;
DROP INDEX IF EXISTS public.dim_customer_idx_dim_customer_normalized_name;
DROP INDEX IF EXISTS public.dim_customer_idx_dim_customer_enabled_name;
DROP INDEX IF EXISTS public.dim_customer_alias_idx_dim_customer_alias_customer;
DROP INDEX IF EXISTS public.dim_channel_source_idx_source_code;
DROP INDEX IF EXISTS public.dim_channel_source_idx_channel_id;
DROP INDEX IF EXISTS public.dim_channel_idx_parent_id;
DROP INDEX IF EXISTS public.dim_channel_idx_channel_key;
DROP INDEX IF EXISTS public.business_daily_record_head_idx_daily_record_head_change_set;
DROP INDEX IF EXISTS public.business_daily_change_set_idx_daily_change_set_undo_expiry;
DROP INDEX IF EXISTS public.business_daily_change_set_idx_daily_change_set_origin;
DROP INDEX IF EXISTS public.business_daily_change_set_idx_daily_change_set_created;
DROP INDEX IF EXISTS public.business_daily_change_set_fk_daily_change_set_superseded_actor;
DROP INDEX IF EXISTS public.business_daily_change_request_idx_daily_request_expiry;
DROP INDEX IF EXISTS public.business_daily_change_request_idx_daily_request_change_set;
DROP INDEX IF EXISTS public.business_daily_change_item_idx_daily_change_item_pending;
DROP INDEX IF EXISTS public.business_daily_change_item_idx_daily_change_item_dataset_date;
DROP INDEX IF EXISTS public.business_daily_change_item_fk_superseded_actor;
DROP INDEX IF EXISTS public.biz_target_monthly_idx_year_month;
DROP INDEX IF EXISTS public.biz_target_monthly_idx_version_id;
DROP INDEX IF EXISTS public.biz_target_monthly_idx_staff_id;
DROP INDEX IF EXISTS public.biz_target_monthly_idx_department_id;
DROP INDEX IF EXISTS public.biz_target_monthly_idx_channel_id;
DROP INDEX IF EXISTS public.biz_labor_cost_monthly_idx_year_month;
DROP INDEX IF EXISTS public.biz_labor_cost_monthly_idx_department_id;
DROP INDEX IF EXISTS public.biz_delivery_target_monthly_idx_year_month;
DROP INDEX IF EXISTS public.biz_delivery_target_monthly_idx_engineer_id;
DROP INDEX IF EXISTS public.biz_delivery_target_monthly_idx_department_id;
DROP INDEX IF EXISTS public.biz_channel_cost_monthly_idx_year_month;
DROP INDEX IF EXISTS public.biz_channel_cost_monthly_idx_channel_id;
DROP INDEX IF EXISTS public.admin_audit_log_idx_admin_audit_target_created;
DROP INDEX IF EXISTS public.admin_audit_log_idx_admin_audit_actor_created;
ALTER TABLE IF EXISTS ONLY public.user_session DROP CONSTRAINT IF EXISTS user_session_pkey;
ALTER TABLE IF EXISTS ONLY public.schema_migrations DROP CONSTRAINT IF EXISTS schema_migrations_pkey;
ALTER TABLE IF EXISTS ONLY public.import_batch DROP CONSTRAINT IF EXISTS import_batch_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_version_sales_daily DROP CONSTRAINT IF EXISTS fact_version_sales_daily_uq_fact_version_sales_daily_record_uid;
ALTER TABLE IF EXISTS ONLY public.fact_version_sales_daily DROP CONSTRAINT IF EXISTS fact_version_sales_daily_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_order DROP CONSTRAINT IF EXISTS fact_revenue_order_uq_fact_revenue_order_record_uid;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_order DROP CONSTRAINT IF EXISTS fact_revenue_order_uq_fact_revenue_order_order_no;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_order DROP CONSTRAINT IF EXISTS fact_revenue_order_uk_revenue_order_source_row_hash;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_order DROP CONSTRAINT IF EXISTS fact_revenue_order_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_monthly_override DROP CONSTRAINT IF EXISTS fact_revenue_monthly_override_uq_month_department;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_monthly_override DROP CONSTRAINT IF EXISTS fact_revenue_monthly_override_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_daily DROP CONSTRAINT IF EXISTS fact_revenue_daily_uq_fact_revenue_daily_record_uid;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_daily DROP CONSTRAINT IF EXISTS fact_revenue_daily_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_channel_monthly DROP CONSTRAINT IF EXISTS fact_revenue_channel_monthly_uq_month_level_scope;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_channel_monthly DROP CONSTRAINT IF EXISTS fact_revenue_channel_monthly_uk_revenue_monthly_source_hash;
ALTER TABLE IF EXISTS ONLY public.fact_revenue_channel_monthly DROP CONSTRAINT IF EXISTS fact_revenue_channel_monthly_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_renewal_daily DROP CONSTRAINT IF EXISTS fact_renewal_daily_uq_fact_renewal_daily_record_uid;
ALTER TABLE IF EXISTS ONLY public.fact_renewal_daily DROP CONSTRAINT IF EXISTS fact_renewal_daily_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial DROP CONSTRAINT IF EXISTS fact_presale_trial_uk_presale_trial_code;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial DROP CONSTRAINT IF EXISTS fact_presale_trial_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_extension DROP CONSTRAINT IF EXISTS fact_presale_trial_extension_uk_presale_extension_request;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_extension DROP CONSTRAINT IF EXISTS fact_presale_trial_extension_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_behavior DROP CONSTRAINT IF EXISTS fact_presale_trial_behavior_uk_presale_behavior_event;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_behavior DROP CONSTRAINT IF EXISTS fact_presale_trial_behavior_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_assignment DROP CONSTRAINT IF EXISTS fact_presale_trial_assignment_uk_presale_assignment_event;
ALTER TABLE IF EXISTS ONLY public.fact_presale_trial_assignment DROP CONSTRAINT IF EXISTS fact_presale_trial_assignment_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_opening_account_daily DROP CONSTRAINT IF EXISTS fact_opening_account_daily_uq_fact_opening_daily_record_uid;
ALTER TABLE IF EXISTS ONLY public.fact_opening_account_daily DROP CONSTRAINT IF EXISTS fact_opening_account_daily_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_delivery_order DROP CONSTRAINT IF EXISTS fact_delivery_order_uq_fact_delivery_order_record_uid;
ALTER TABLE IF EXISTS ONLY public.fact_delivery_order DROP CONSTRAINT IF EXISTS fact_delivery_order_uq_fact_delivery_order_code;
ALTER TABLE IF EXISTS ONLY public.fact_delivery_order DROP CONSTRAINT IF EXISTS fact_delivery_order_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_customer_refund DROP CONSTRAINT IF EXISTS fact_customer_refund_uk_customer_refund_source_hash;
ALTER TABLE IF EXISTS ONLY public.fact_customer_refund DROP CONSTRAINT IF EXISTS fact_customer_refund_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_compute_usage_range_period DROP CONSTRAINT IF EXISTS fact_compute_usage_range_period_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_compute_usage_daily DROP CONSTRAINT IF EXISTS fact_compute_usage_daily_uniq_stat_date;
ALTER TABLE IF EXISTS ONLY public.fact_compute_usage_daily DROP CONSTRAINT IF EXISTS fact_compute_usage_daily_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_compute_platform_period DROP CONSTRAINT IF EXISTS fact_compute_platform_period_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_compute_level_deduct_period DROP CONSTRAINT IF EXISTS fact_compute_level_deduct_period_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_compute_customer_summary_period DROP CONSTRAINT IF EXISTS fact_compute_customer_summary_period_pkey;
ALTER TABLE IF EXISTS ONLY public.fact_compute_customer_snapshot DROP CONSTRAINT IF EXISTS fact_compute_customer_snapshot_uniq_snapshot_customer_level;
ALTER TABLE IF EXISTS ONLY public.fact_compute_customer_snapshot DROP CONSTRAINT IF EXISTS fact_compute_customer_snapshot_pkey;
ALTER TABLE IF EXISTS ONLY public.dim_user DROP CONSTRAINT IF EXISTS dim_user_uq_user_username;
ALTER TABLE IF EXISTS ONLY public.dim_user DROP CONSTRAINT IF EXISTS dim_user_uq_dim_user_staff_id;
ALTER TABLE IF EXISTS ONLY public.dim_user DROP CONSTRAINT IF EXISTS dim_user_pkey;
ALTER TABLE IF EXISTS ONLY public.dim_staff DROP CONSTRAINT IF EXISTS dim_staff_uq_dim_staff_code;
ALTER TABLE IF EXISTS ONLY public.dim_staff DROP CONSTRAINT IF EXISTS dim_staff_pkey;
ALTER TABLE IF EXISTS ONLY public.dim_role DROP CONSTRAINT IF EXISTS dim_role_pkey;
ALTER TABLE IF EXISTS ONLY public.dim_product_version DROP CONSTRAINT IF EXISTS dim_product_version_uq_dim_product_version_key;
ALTER TABLE IF EXISTS ONLY public.dim_product_version DROP CONSTRAINT IF EXISTS dim_product_version_pkey;
ALTER TABLE IF EXISTS ONLY public.dim_department DROP CONSTRAINT IF EXISTS dim_department_uq_dim_department_code;
ALTER TABLE IF EXISTS ONLY public.dim_department DROP CONSTRAINT IF EXISTS dim_department_pkey;
ALTER TABLE IF EXISTS ONLY public.dim_customer DROP CONSTRAINT IF EXISTS dim_customer_uq_dim_customer_code;
ALTER TABLE IF EXISTS ONLY public.dim_customer DROP CONSTRAINT IF EXISTS dim_customer_pkey;
ALTER TABLE IF EXISTS ONLY public.dim_customer_alias DROP CONSTRAINT IF EXISTS dim_customer_alias_uq_dim_customer_alias_normalized_name;
ALTER TABLE IF EXISTS ONLY public.dim_customer_alias DROP CONSTRAINT IF EXISTS dim_customer_alias_pkey;
ALTER TABLE IF EXISTS ONLY public.dim_compute_level DROP CONSTRAINT IF EXISTS dim_compute_level_pkey;
ALTER TABLE IF EXISTS ONLY public.dim_channel DROP CONSTRAINT IF EXISTS dim_channel_uq_dim_channel_key;
ALTER TABLE IF EXISTS ONLY public.dim_channel_source DROP CONSTRAINT IF EXISTS dim_channel_source_uq_dim_channel_source_code;
ALTER TABLE IF EXISTS ONLY public.dim_channel_source DROP CONSTRAINT IF EXISTS dim_channel_source_pkey;
ALTER TABLE IF EXISTS ONLY public.dim_channel DROP CONSTRAINT IF EXISTS dim_channel_pkey;
ALTER TABLE IF EXISTS ONLY public.business_daily_record_head DROP CONSTRAINT IF EXISTS business_daily_record_head_pkey;
ALTER TABLE IF EXISTS ONLY public.business_daily_dataset_state DROP CONSTRAINT IF EXISTS business_daily_dataset_state_pkey;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_set DROP CONSTRAINT IF EXISTS business_daily_change_set_uq_daily_change_set_request;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_set DROP CONSTRAINT IF EXISTS business_daily_change_set_uq_daily_change_set_actor_key;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_set DROP CONSTRAINT IF EXISTS business_daily_change_set_pkey;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_request DROP CONSTRAINT IF EXISTS business_daily_change_request_uq_daily_request_actor_key;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_request DROP CONSTRAINT IF EXISTS business_daily_change_request_pkey;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_item DROP CONSTRAINT IF EXISTS business_daily_change_item_uq_daily_change_item_record;
ALTER TABLE IF EXISTS ONLY public.business_daily_change_item DROP CONSTRAINT IF EXISTS business_daily_change_item_pkey;
ALTER TABLE IF EXISTS ONLY public.biz_target_monthly DROP CONSTRAINT IF EXISTS biz_target_monthly_uq_target_month_department;
ALTER TABLE IF EXISTS ONLY public.biz_target_monthly DROP CONSTRAINT IF EXISTS biz_target_monthly_pkey;
ALTER TABLE IF EXISTS ONLY public.biz_labor_cost_monthly DROP CONSTRAINT IF EXISTS biz_labor_cost_monthly_uq_labor_cost_month_type;
ALTER TABLE IF EXISTS ONLY public.biz_labor_cost_monthly DROP CONSTRAINT IF EXISTS biz_labor_cost_monthly_pkey;
ALTER TABLE IF EXISTS ONLY public.biz_delivery_target_monthly DROP CONSTRAINT IF EXISTS biz_delivery_target_monthly_uq_delivery_target_month_engineer;
ALTER TABLE IF EXISTS ONLY public.biz_delivery_target_monthly DROP CONSTRAINT IF EXISTS biz_delivery_target_monthly_pkey;
ALTER TABLE IF EXISTS ONLY public.biz_channel_cost_monthly DROP CONSTRAINT IF EXISTS biz_channel_cost_monthly_uq_channel_cost_month;
ALTER TABLE IF EXISTS ONLY public.biz_channel_cost_monthly DROP CONSTRAINT IF EXISTS biz_channel_cost_monthly_pkey;
ALTER TABLE IF EXISTS ONLY public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_pkey;
DROP VIEW IF EXISTS public.v_target_monthly_effective;
DROP VIEW IF EXISTS public.v_revenue_refund_canonical;
DROP VIEW IF EXISTS public.v_revenue_gross_canonical;
DROP VIEW IF EXISTS public.v_revenue_monthly_effective_override;
DROP VIEW IF EXISTS public.v_revenue_company_monthly_allocated;
DROP VIEW IF EXISTS public.v_department_closure;
DROP TABLE IF EXISTS public.user_session;
DROP TABLE IF EXISTS public.schema_migrations;
DROP TABLE IF EXISTS public.import_batch;
DROP TABLE IF EXISTS public.fact_version_sales_daily;
DROP TABLE IF EXISTS public.fact_revenue_order;
DROP TABLE IF EXISTS public.fact_revenue_monthly_override;
DROP TABLE IF EXISTS public.fact_revenue_daily;
DROP TABLE IF EXISTS public.fact_revenue_channel_monthly;
DROP TABLE IF EXISTS public.fact_renewal_daily;
DROP TABLE IF EXISTS public.fact_presale_trial_extension;
DROP TABLE IF EXISTS public.fact_presale_trial_behavior;
DROP TABLE IF EXISTS public.fact_presale_trial_assignment;
DROP TABLE IF EXISTS public.fact_presale_trial;
DROP TABLE IF EXISTS public.fact_opening_account_daily;
DROP TABLE IF EXISTS public.fact_delivery_order;
DROP TABLE IF EXISTS public.fact_customer_refund;
DROP TABLE IF EXISTS public.fact_compute_usage_range_period;
DROP TABLE IF EXISTS public.fact_compute_usage_daily;
DROP TABLE IF EXISTS public.fact_compute_platform_period;
DROP TABLE IF EXISTS public.fact_compute_level_deduct_period;
DROP TABLE IF EXISTS public.fact_compute_customer_summary_period;
DROP TABLE IF EXISTS public.fact_compute_customer_snapshot;
DROP TABLE IF EXISTS public.dim_user;
DROP TABLE IF EXISTS public.dim_staff;
DROP TABLE IF EXISTS public.dim_role;
DROP TABLE IF EXISTS public.dim_product_version;
DROP TABLE IF EXISTS public.dim_department;
DROP TABLE IF EXISTS public.dim_customer_alias;
DROP TABLE IF EXISTS public.dim_customer;
DROP TABLE IF EXISTS public.dim_compute_level;
DROP TABLE IF EXISTS public.dim_channel_source;
DROP TABLE IF EXISTS public.dim_channel;
DROP TABLE IF EXISTS public.business_daily_record_head;
DROP TABLE IF EXISTS public.business_daily_dataset_state;
DROP TABLE IF EXISTS public.business_daily_change_set;
DROP TABLE IF EXISTS public.business_daily_change_request;
DROP TABLE IF EXISTS public.business_daily_change_item;
DROP TABLE IF EXISTS public.biz_target_monthly;
DROP TABLE IF EXISTS public.biz_labor_cost_monthly;
DROP TABLE IF EXISTS public.biz_delivery_target_monthly;
DROP TABLE IF EXISTS public.biz_channel_cost_monthly;
DROP TABLE IF EXISTS public.admin_audit_log;
DROP FUNCTION IF EXISTS public.set_updated_at();
DROP EXTENSION IF EXISTS vector;
--
-- Name: vector; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;


--
-- Name: EXTENSION vector; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION vector IS 'vector data type and ivfflat and hnsw access methods';


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = LOCALTIMESTAMP;
  RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: admin_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_audit_log (
    audit_id bigint NOT NULL,
    actor_user_id bigint NOT NULL,
    target_user_id bigint,
    action_type character varying(64) NOT NULL,
    status character varying(16) DEFAULT 'success'::character varying NOT NULL,
    target_type character varying(64) NOT NULL,
    target_id character varying(128) DEFAULT NULL::character varying,
    metadata_json jsonb,
    error_summary text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: admin_audit_log_audit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.admin_audit_log ALTER COLUMN audit_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.admin_audit_log_audit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: biz_channel_cost_monthly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.biz_channel_cost_monthly (
    cost_id bigint NOT NULL,
    year_month character(7) NOT NULL,
    channel_id bigint NOT NULL,
    operations_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    labor_amount_yuan numeric(18,2) DEFAULT NULL::numeric,
    investment_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    refund_amount_yuan numeric(18,2) DEFAULT NULL::numeric
);


--
-- Name: biz_channel_cost_monthly_cost_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.biz_channel_cost_monthly ALTER COLUMN cost_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.biz_channel_cost_monthly_cost_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: biz_delivery_target_monthly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.biz_delivery_target_monthly (
    delivery_target_id bigint NOT NULL,
    year_month character(7) NOT NULL,
    department_id bigint,
    engineer_id bigint NOT NULL,
    target_count integer DEFAULT 15 NOT NULL
);


--
-- Name: biz_delivery_target_monthly_delivery_target_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.biz_delivery_target_monthly ALTER COLUMN delivery_target_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.biz_delivery_target_monthly_delivery_target_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: biz_labor_cost_monthly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.biz_labor_cost_monthly (
    labor_cost_id bigint NOT NULL,
    year_month character(7) NOT NULL,
    cost_type character varying(30) NOT NULL,
    department_id bigint,
    amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL
);


--
-- Name: biz_labor_cost_monthly_labor_cost_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.biz_labor_cost_monthly ALTER COLUMN labor_cost_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.biz_labor_cost_monthly_labor_cost_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: biz_target_monthly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.biz_target_monthly (
    target_id bigint NOT NULL,
    year_month character(7) NOT NULL,
    department_id bigint,
    staff_id bigint,
    channel_id bigint,
    version_id bigint,
    target_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    target_opening_count integer DEFAULT 0 NOT NULL,
    target_order_count integer DEFAULT 0 NOT NULL,
    department_target_scope_id bigint GENERATED ALWAYS AS (
CASE
    WHEN (staff_id IS NULL) THEN department_id
    ELSE NULL::bigint
END) STORED
);


--
-- Name: biz_target_monthly_target_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.biz_target_monthly ALTER COLUMN target_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.biz_target_monthly_target_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: business_daily_change_item; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_daily_change_item (
    item_id bigint NOT NULL,
    change_set_id bigint NOT NULL,
    dataset_key character varying(40) NOT NULL COLLATE pg_catalog."C",
    record_uid character(36) NOT NULL COLLATE pg_catalog."C",
    action character varying(16) NOT NULL COLLATE pg_catalog."C",
    record_date date NOT NULL,
    before_version bigint,
    after_version bigint NOT NULL,
    before_hash character(64) DEFAULT NULL::bpchar COLLATE pg_catalog."C",
    after_hash character(64) DEFAULT NULL::bpchar COLLATE pg_catalog."C",
    before_json jsonb,
    after_json jsonb,
    superseded_at timestamp(6) without time zone DEFAULT NULL::timestamp without time zone,
    superseded_source character varying(64) DEFAULT NULL::character varying,
    superseded_by_actor_user_id bigint,
    superseded_by_audit_id bigint
);


--
-- Name: business_daily_change_item_item_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.business_daily_change_item ALTER COLUMN item_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.business_daily_change_item_item_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: business_daily_change_request; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_daily_change_request (
    request_id character(36) NOT NULL COLLATE pg_catalog."C",
    request_key character varying(128) DEFAULT NULL::character varying COLLATE pg_catalog."C",
    actor_user_id bigint NOT NULL,
    dataset_key character varying(40) DEFAULT NULL::character varying COLLATE pg_catalog."C",
    operation character varying(16) NOT NULL COLLATE pg_catalog."C",
    record_uid character(36) DEFAULT NULL::bpchar COLLATE pg_catalog."C",
    expected_version bigint,
    payload_json jsonb,
    state_hash character(64) DEFAULT NULL::bpchar COLLATE pg_catalog."C",
    status character varying(16) NOT NULL COLLATE pg_catalog."C",
    result_json jsonb,
    expires_at timestamp(6) without time zone NOT NULL,
    change_set_id bigint,
    created_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: business_daily_change_set; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_daily_change_set (
    change_set_id bigint NOT NULL,
    request_id character(36) NOT NULL COLLATE pg_catalog."C",
    request_key character varying(128) NOT NULL COLLATE pg_catalog."C",
    actor_user_id bigint NOT NULL,
    kind character varying(32) NOT NULL COLLATE pg_catalog."C",
    reason character varying(500) NOT NULL,
    origin_change_set_id bigint,
    row_count integer NOT NULL,
    created_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    undo_expires_at timestamp(6) without time zone NOT NULL,
    reverted_by_change_set_id bigint,
    reverted_at timestamp(6) without time zone DEFAULT NULL::timestamp without time zone,
    superseded_at timestamp(6) without time zone DEFAULT NULL::timestamp without time zone,
    superseded_source character varying(64) DEFAULT NULL::character varying,
    superseded_by_actor_user_id bigint,
    superseded_by_audit_id bigint,
    payload_purged_at timestamp(6) without time zone DEFAULT NULL::timestamp without time zone,
    metadata_json jsonb
);


--
-- Name: business_daily_change_set_change_set_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.business_daily_change_set ALTER COLUMN change_set_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.business_daily_change_set_change_set_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: business_daily_dataset_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_daily_dataset_state (
    dataset_key character varying(40) NOT NULL COLLATE pg_catalog."C",
    authority_scope character varying(32) DEFAULT 'business'::character varying NOT NULL COLLATE pg_catalog."C",
    generation bigint DEFAULT 0 NOT NULL,
    last_change_set_id bigint,
    updated_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: business_daily_record_head; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_daily_record_head (
    dataset_key character varying(40) NOT NULL COLLATE pg_catalog."C",
    record_uid character(36) NOT NULL COLLATE pg_catalog."C",
    authority_scope character varying(32) DEFAULT 'business'::character varying NOT NULL COLLATE pg_catalog."C",
    version bigint DEFAULT 1 NOT NULL,
    is_deleted smallint DEFAULT 0 NOT NULL,
    current_hash character(64) DEFAULT NULL::bpchar COLLATE pg_catalog."C",
    last_change_set_id bigint,
    last_source character varying(32) DEFAULT 'baseline'::character varying NOT NULL COLLATE pg_catalog."C",
    updated_at timestamp(6) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: dim_channel; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_channel (
    channel_id bigint NOT NULL,
    channel_key character varying(50) NOT NULL,
    channel_name character varying(100) NOT NULL,
    parent_id bigint,
    zone_name character varying(100) DEFAULT NULL::character varying,
    city_list_json jsonb,
    is_enabled smallint DEFAULT 1 NOT NULL
);


--
-- Name: dim_channel_channel_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dim_channel ALTER COLUMN channel_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.dim_channel_channel_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dim_channel_source; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_channel_source (
    source_id bigint NOT NULL,
    source_code character varying(100) NOT NULL,
    source_name character varying(200) NOT NULL,
    channel_id bigint,
    is_excluded smallint DEFAULT 0 NOT NULL
);


--
-- Name: dim_channel_source_source_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dim_channel_source ALTER COLUMN source_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.dim_channel_source_source_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dim_compute_level; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_compute_level (
    level smallint NOT NULL,
    level_name character varying(50) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);


--
-- Name: dim_customer; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_customer (
    customer_id bigint NOT NULL,
    customer_code character varying(64) NOT NULL COLLATE pg_catalog."C",
    canonical_name character varying(255) NOT NULL,
    normalized_name character varying(255) NOT NULL COLLATE pg_catalog."C",
    is_enabled smallint DEFAULT 1 NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: dim_customer_alias; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_customer_alias (
    alias_id bigint NOT NULL,
    customer_id bigint NOT NULL,
    alias_name character varying(255) NOT NULL,
    normalized_name character varying(255) NOT NULL COLLATE pg_catalog."C",
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: dim_customer_alias_alias_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dim_customer_alias ALTER COLUMN alias_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.dim_customer_alias_alias_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dim_customer_customer_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dim_customer ALTER COLUMN customer_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.dim_customer_customer_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dim_department; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_department (
    department_id bigint NOT NULL,
    department_code character varying(50) NOT NULL,
    department_name character varying(100) NOT NULL,
    parent_id bigint,
    sort_order integer DEFAULT 0,
    is_enabled smallint DEFAULT 1 NOT NULL
);


--
-- Name: dim_department_department_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dim_department ALTER COLUMN department_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.dim_department_department_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dim_product_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_product_version (
    version_id bigint NOT NULL,
    version_key character varying(50) NOT NULL,
    version_name character varying(100) NOT NULL,
    standard_price_yuan numeric(18,2) DEFAULT 0.00,
    version_type character varying(50) DEFAULT NULL::character varying,
    sort_order integer DEFAULT 0,
    is_trial smallint DEFAULT 0 NOT NULL,
    is_enabled smallint DEFAULT 1 NOT NULL
);


--
-- Name: dim_product_version_version_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dim_product_version ALTER COLUMN version_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.dim_product_version_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dim_role; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_role (
    role_key character varying(32) NOT NULL,
    role_name character varying(64) NOT NULL,
    can_write_business_data smallint DEFAULT 0 NOT NULL,
    can_access_maintenance smallint DEFAULT 1 NOT NULL,
    can_manage_accounts smallint DEFAULT 0 NOT NULL,
    can_bulk_import smallint DEFAULT 0 NOT NULL,
    can_clear_data smallint DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: dim_sales_alias; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_sales_alias (
    alias_id bigint NOT NULL,
    alias_name character varying(80) NOT NULL,
    staff_id bigint,
    channel_key character varying(50) DEFAULT NULL::character varying,
    note character varying(200) DEFAULT NULL::character varying,
    is_enabled smallint DEFAULT 1 NOT NULL,
    CONSTRAINT ck_sales_alias_target CHECK (((staff_id IS NOT NULL) OR (channel_key IS NOT NULL)))
);


--
-- Name: dim_sales_alias_alias_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dim_sales_alias ALTER COLUMN alias_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.dim_sales_alias_alias_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dim_staff; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_staff (
    staff_id bigint NOT NULL,
    staff_code character varying(50) NOT NULL,
    staff_name character varying(100) NOT NULL,
    department_id bigint,
    channel_key character varying(50) DEFAULT NULL::character varying,
    external_bi_user_id character varying(100) DEFAULT NULL::character varying,
    is_sales smallint DEFAULT 0 NOT NULL,
    is_delivery smallint DEFAULT 0 NOT NULL,
    is_success smallint DEFAULT 0 NOT NULL,
    is_enabled smallint DEFAULT 1 NOT NULL
);


--
-- Name: dim_staff_staff_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dim_staff ALTER COLUMN staff_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.dim_staff_staff_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dim_user; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dim_user (
    user_id bigint NOT NULL,
    username character varying(64) NOT NULL,
    password_hash character varying(255) NOT NULL,
    display_name character varying(64) NOT NULL,
    staff_id bigint,
    role character varying(32) DEFAULT 'employee'::character varying NOT NULL,
    is_enabled smallint DEFAULT 1 NOT NULL,
    must_change_password smallint DEFAULT 1 NOT NULL,
    password_changed_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: dim_user_user_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dim_user ALTER COLUMN user_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.dim_user_user_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_compute_customer_snapshot; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_compute_customer_snapshot (
    id bigint NOT NULL,
    snapshot_date date NOT NULL,
    phone character varying(50) DEFAULT ''::character varying NOT NULL,
    nick_name character varying(200) DEFAULT ''::character varying NOT NULL,
    level smallint DEFAULT 0 NOT NULL,
    sales_manager character varying(80) DEFAULT NULL::character varying,
    customer_manager character varying(80) DEFAULT NULL::character varying,
    deduct_points bigint DEFAULT 0 NOT NULL,
    pool_points bigint DEFAULT 0 NOT NULL,
    avg_ai_reply_rate numeric(9,4) DEFAULT 0.0000 NOT NULL,
    video_deduct_points bigint DEFAULT 0 NOT NULL,
    voc_deduct_points bigint DEFAULT 0 NOT NULL,
    synced_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_compute_customer_snapshot_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_compute_customer_snapshot ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_compute_customer_snapshot_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_compute_customer_summary_period; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_compute_customer_summary_period (
    start_time bigint NOT NULL,
    end_time bigint NOT NULL,
    customer_num integer DEFAULT 0 NOT NULL,
    customer_total integer DEFAULT 0 NOT NULL,
    deduct_points bigint DEFAULT 0 NOT NULL,
    pool_points bigint DEFAULT 0 NOT NULL,
    avg_ai_reply_rate numeric(9,4) DEFAULT 0.0000 NOT NULL,
    new_customer_num integer DEFAULT 0 NOT NULL,
    new_shop_num integer DEFAULT 0 NOT NULL,
    video_deduct_points bigint DEFAULT 0 NOT NULL,
    voc_deduct_points bigint DEFAULT 0 NOT NULL,
    synced_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_compute_level_deduct_period; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_compute_level_deduct_period (
    start_time bigint NOT NULL,
    end_time bigint NOT NULL,
    level smallint NOT NULL,
    deduct_points bigint DEFAULT 0 NOT NULL,
    synced_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_compute_platform_period; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_compute_platform_period (
    start_time bigint NOT NULL,
    end_time bigint NOT NULL,
    total_points bigint DEFAULT 0 NOT NULL,
    incr_points bigint DEFAULT 0 NOT NULL,
    deduct_points bigint DEFAULT 0 NOT NULL,
    reply_intercept_deduct_points bigint DEFAULT 0 NOT NULL,
    dialogue_test_deduct_points bigint DEFAULT 0 NOT NULL,
    synced_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_compute_usage_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_compute_usage_daily (
    id bigint NOT NULL,
    stat_date date NOT NULL,
    usage_points bigint DEFAULT 0 NOT NULL,
    added_points bigint DEFAULT 0 NOT NULL,
    capacity_points bigint DEFAULT 0 NOT NULL,
    target_points bigint DEFAULT 0 NOT NULL,
    deduct_points bigint DEFAULT 0 NOT NULL,
    incr_points bigint DEFAULT 0 NOT NULL,
    pool_points bigint DEFAULT 0 NOT NULL,
    ocr_deduct_points bigint DEFAULT 0 NOT NULL,
    voc_deduct_points bigint DEFAULT 0 NOT NULL,
    video_deduct_points bigint DEFAULT 0 NOT NULL,
    reply_intercept_deduct_points bigint DEFAULT 0 NOT NULL,
    dialogue_test_deduct_points bigint DEFAULT 0 NOT NULL,
    synced_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_compute_usage_daily_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_compute_usage_daily ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_compute_usage_daily_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_compute_usage_range_period; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_compute_usage_range_period (
    start_time bigint NOT NULL,
    end_time bigint NOT NULL,
    usage_range character varying(100) NOT NULL,
    customer_count integer DEFAULT 0 NOT NULL,
    synced_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_current_customer_deal; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_current_customer_deal (
    id bigint NOT NULL,
    account_key character varying(120) NOT NULL,
    deal_date date NOT NULL,
    from_level smallint DEFAULT 0 NOT NULL,
    to_level smallint DEFAULT 0 NOT NULL,
    nick_name character varying(200) DEFAULT ''::character varying NOT NULL,
    company_name character varying(200) DEFAULT ''::character varying NOT NULL,
    sales_manager character varying(80) DEFAULT NULL::character varying,
    channel_key character varying(50) DEFAULT NULL::character varying,
    customer_id bigint,
    detected_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_current_customer_deal_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_current_customer_deal ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_current_customer_deal_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_current_customer_snapshot; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_current_customer_snapshot (
    id bigint NOT NULL,
    snapshot_date date NOT NULL,
    account_key character varying(120) NOT NULL,
    phone character varying(50) DEFAULT ''::character varying NOT NULL,
    nick_name character varying(200) DEFAULT ''::character varying NOT NULL,
    company_name character varying(200) DEFAULT ''::character varying NOT NULL,
    level smallint DEFAULT 0 NOT NULL,
    sales_manager character varying(80) DEFAULT NULL::character varying,
    customer_manager character varying(80) DEFAULT NULL::character varying,
    opened_at timestamp(0) without time zone,
    expires_at timestamp(0) without time zone,
    customer_id bigint,
    synced_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_current_customer_snapshot_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_current_customer_snapshot ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_current_customer_snapshot_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_customer_refund; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_customer_refund (
    refund_id bigint NOT NULL,
    customer_name character varying(255) NOT NULL,
    customer_id bigint,
    customer_name_normalized character varying(255) NOT NULL,
    refund_at timestamp(0) without time zone NOT NULL,
    payment_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    refund_amount_yuan numeric(18,2) NOT NULL,
    sales_staff_id bigint,
    sales_name_raw character varying(100) DEFAULT NULL::character varying,
    manager_name_raw character varying(100) DEFAULT NULL::character varying,
    sales_commission_deduction_yuan numeric(18,2) DEFAULT NULL::numeric,
    manager_commission_deduction_yuan numeric(18,2) DEFAULT NULL::numeric,
    data_origin character varying(30) DEFAULT 'customer_workbook'::character varying NOT NULL,
    source_workbook character varying(255) NOT NULL,
    source_sheet character varying(100) NOT NULL,
    source_row_no integer NOT NULL,
    source_row_hash character(64) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_customer_refund_amount CHECK ((refund_amount_yuan > (0)::numeric))
);


--
-- Name: fact_customer_refund_refund_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_customer_refund ALTER COLUMN refund_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_customer_refund_refund_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_delivery_order; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_delivery_order (
    delivery_order_id bigint NOT NULL,
    delivery_date date NOT NULL,
    engineer_id bigint NOT NULL,
    customer_name character varying(200) DEFAULT NULL::character varying,
    order_price_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    knowledge_base_configured smallint DEFAULT 1 NOT NULL,
    record_uid character(36) DEFAULT (gen_random_uuid())::text NOT NULL COLLATE pg_catalog."C",
    delivery_order_code character varying(100) NOT NULL
);


--
-- Name: fact_delivery_order_delivery_order_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_delivery_order ALTER COLUMN delivery_order_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_delivery_order_delivery_order_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_opening_account_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_opening_account_daily (
    id bigint NOT NULL,
    stat_date date NOT NULL,
    channel_id bigint,
    staff_id bigint,
    opening_count integer DEFAULT 0 NOT NULL,
    opening_metric_type character varying(30) DEFAULT NULL::character varying,
    record_uid character(36) DEFAULT (gen_random_uuid())::text NOT NULL COLLATE pg_catalog."C"
);


--
-- Name: fact_opening_account_daily_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_opening_account_daily ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_opening_account_daily_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_presale_trial; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_presale_trial (
    trial_id bigint NOT NULL,
    trial_code character varying(64) NOT NULL,
    customer_code character varying(64) NOT NULL,
    customer_name character varying(255) NOT NULL,
    customer_id bigint,
    channel_id bigint NOT NULL,
    config_owner_id bigint,
    account_opened_date date,
    expected_version_id bigint,
    purchased_version_id bigint,
    expected_price_yuan numeric(18,2) DEFAULT NULL::numeric,
    trial_start_date date NOT NULL,
    base_expiry_date date NOT NULL,
    current_expiry_date date NOT NULL,
    total_extension_days integer DEFAULT 0 NOT NULL,
    first_login_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    initialization_completed_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    product_sync_completed_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    script_supplement_completed_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    trial_completed_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    deal_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    cancelled_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    lost_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    actual_deal_amount_yuan numeric(18,2) DEFAULT NULL::numeric,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    data_origin character varying(30) DEFAULT 'business'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_presale_trial_dates CHECK ((current_expiry_date >= base_expiry_date)),
    CONSTRAINT chk_presale_trial_extension_days CHECK ((total_extension_days >= 0)),
    CONSTRAINT chk_presale_trial_status CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'completed'::character varying, 'won'::character varying, 'lost'::character varying, 'cancelled'::character varying])::text[])))
);


--
-- Name: fact_presale_trial_assignment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_presale_trial_assignment (
    assignment_id bigint NOT NULL,
    trial_id bigint NOT NULL,
    channel_id bigint NOT NULL,
    staff_id bigint NOT NULL,
    assigned_at timestamp(0) without time zone NOT NULL,
    ended_at timestamp(0) without time zone DEFAULT NULL::timestamp without time zone,
    created_by character varying(100) DEFAULT NULL::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_presale_assignment_range CHECK (((ended_at IS NULL) OR (ended_at >= assigned_at)))
);


--
-- Name: fact_presale_trial_assignment_assignment_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_presale_trial_assignment ALTER COLUMN assignment_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_presale_trial_assignment_assignment_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_presale_trial_behavior; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_presale_trial_behavior (
    behavior_id bigint NOT NULL,
    trial_id bigint NOT NULL,
    behavior_type character varying(40) DEFAULT 'trial_usage'::character varying NOT NULL,
    behavior_at timestamp(0) without time zone NOT NULL,
    source character varying(50) DEFAULT NULL::character varying,
    payload_json jsonb,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_presale_trial_behavior_behavior_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_presale_trial_behavior ALTER COLUMN behavior_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_presale_trial_behavior_behavior_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_presale_trial_extension; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_presale_trial_extension (
    extension_id bigint NOT NULL,
    trial_id bigint NOT NULL,
    additional_days integer NOT NULL,
    previous_expiry_date date NOT NULL,
    new_expiry_date date NOT NULL,
    reason character varying(500) DEFAULT NULL::character varying,
    requested_by character varying(100) DEFAULT NULL::character varying,
    approved_by character varying(100) DEFAULT NULL::character varying,
    created_by character varying(100) DEFAULT NULL::character varying,
    request_key character varying(80) NOT NULL,
    approved_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_presale_extension_dates CHECK ((new_expiry_date > previous_expiry_date)),
    CONSTRAINT chk_presale_extension_days CHECK (((additional_days >= 1) AND (additional_days <= 365)))
);


--
-- Name: fact_presale_trial_extension_extension_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_presale_trial_extension ALTER COLUMN extension_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_presale_trial_extension_extension_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_presale_trial_trial_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_presale_trial ALTER COLUMN trial_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_presale_trial_trial_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_renewal_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_renewal_daily (
    id bigint NOT NULL,
    stat_date date NOT NULL,
    channel_id bigint,
    version_id bigint,
    due_count integer DEFAULT 0 NOT NULL,
    renewed_count integer DEFAULT 0 NOT NULL,
    renewal_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    record_uid character(36) DEFAULT (gen_random_uuid())::text NOT NULL COLLATE pg_catalog."C"
);


--
-- Name: fact_renewal_daily_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_renewal_daily ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_renewal_daily_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_revenue_channel_monthly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_revenue_channel_monthly (
    monthly_revenue_id bigint NOT NULL,
    year_month character(7) NOT NULL,
    record_level character varying(20) NOT NULL,
    channel_id bigint,
    scope_channel_id bigint GENERATED ALWAYS AS (
CASE
    WHEN ((record_level)::text = 'channel'::text) THEN channel_id
    ELSE (0)::bigint
END) STORED,
    source_name_raw character varying(100) DEFAULT NULL::character varying,
    gross_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    refund_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    net_amount_yuan numeric(18,2) GENERATED ALWAYS AS ((gross_amount_yuan - refund_amount_yuan)) STORED,
    source_workbook character varying(255) NOT NULL,
    source_sheet character varying(100) NOT NULL,
    source_row_no integer NOT NULL,
    import_batch_id character varying(64) DEFAULT NULL::character varying,
    source_row_hash character(64) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_revenue_monthly_level_channel CHECK (((((record_level)::text = 'total'::text) AND (channel_id IS NULL)) OR (((record_level)::text = 'channel'::text) AND (channel_id IS NOT NULL)) OR (((record_level)::text = 'structure'::text) AND (channel_id IS NULL))))
);


--
-- Name: fact_revenue_channel_monthly_monthly_revenue_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_revenue_channel_monthly ALTER COLUMN monthly_revenue_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_revenue_channel_monthly_monthly_revenue_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_revenue_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_revenue_daily (
    id bigint NOT NULL,
    stat_date date NOT NULL,
    channel_id bigint,
    staff_id bigint,
    department_id bigint,
    version_id bigint,
    order_type character varying(20) NOT NULL,
    ownership_level character varying(20) DEFAULT NULL::character varying,
    attribution_note character varying(255) DEFAULT NULL::character varying,
    recovered_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    actual_opening_count integer DEFAULT 0 NOT NULL,
    order_count integer DEFAULT 0 NOT NULL,
    record_uid character(36) DEFAULT (gen_random_uuid())::text NOT NULL COLLATE pg_catalog."C"
);


--
-- Name: fact_revenue_daily_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_revenue_daily ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_revenue_daily_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_revenue_monthly_override; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_revenue_monthly_override (
    override_id bigint NOT NULL,
    year_month character(7) NOT NULL,
    department_id bigint NOT NULL,
    channel_id bigint,
    recovered_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    actual_opening_count integer DEFAULT 0 NOT NULL,
    order_count integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_revenue_monthly_override_override_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_revenue_monthly_override ALTER COLUMN override_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_revenue_monthly_override_override_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_revenue_order; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_revenue_order (
    order_id bigint NOT NULL,
    stat_date date,
    year_month character(7) GENERATED ALWAYS AS (((lpad((EXTRACT(year FROM stat_date))::text, 4, '0'::text) || '-'::text) || lpad((EXTRACT(month FROM stat_date))::text, 2, '0'::text))) STORED,
    staff_id bigint,
    sales_name_raw character varying(100) DEFAULT NULL::character varying,
    channel_id bigint,
    channel_source_id bigint,
    channel_name_raw character varying(100) DEFAULT NULL::character varying,
    version_id bigint,
    version_name_raw character varying(100) DEFAULT NULL::character varying,
    order_no character varying(100) NOT NULL,
    customer_name character varying(255) DEFAULT NULL::character varying,
    customer_id bigint,
    wechat_group_name character varying(255) DEFAULT NULL::character varying,
    system_owner_name character varying(255) DEFAULT NULL::character varying,
    sales_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    price_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    refund_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    net_amount_yuan numeric(18,2) GENERATED ALWAYS AS ((sales_amount_yuan - refund_amount_yuan)) STORED,
    order_type character varying(30) DEFAULT 'self_operated'::character varying NOT NULL,
    ownership_level character varying(20) DEFAULT NULL::character varying,
    department_id bigint,
    attribution_note character varying(255) DEFAULT NULL::character varying,
    remark text,
    other_note text,
    source_workbook character varying(255) DEFAULT NULL::character varying,
    source_sheet character varying(100) DEFAULT NULL::character varying,
    source_row_no integer,
    import_batch_id character varying(64) DEFAULT NULL::character varying,
    source_row_hash character(64) DEFAULT NULL::bpchar,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    record_uid character(36) DEFAULT (gen_random_uuid())::text NOT NULL COLLATE pg_catalog."C"
);


--
-- Name: fact_revenue_order_order_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_revenue_order ALTER COLUMN order_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_revenue_order_order_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: fact_version_sales_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fact_version_sales_daily (
    id bigint NOT NULL,
    stat_date date NOT NULL,
    version_id bigint NOT NULL,
    channel_id bigint,
    units integer DEFAULT 0 NOT NULL,
    recovered_amount_yuan numeric(18,2) DEFAULT 0.00 NOT NULL,
    mom_rate numeric(6,2) DEFAULT NULL::numeric,
    record_uid character(36) DEFAULT (gen_random_uuid())::text NOT NULL COLLATE pg_catalog."C"
);


--
-- Name: fact_version_sales_daily_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.fact_version_sales_daily ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.fact_version_sales_daily_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: import_batch; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.import_batch (
    batch_id bigint NOT NULL,
    module character varying(50) NOT NULL,
    file_name character varying(255) NOT NULL,
    total_rows integer DEFAULT 0 NOT NULL,
    success_rows integer DEFAULT 0 NOT NULL,
    failed_rows integer DEFAULT 0 NOT NULL,
    created_at timestamp(0) without time zone NOT NULL
);


--
-- Name: import_batch_batch_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.import_batch ALTER COLUMN batch_id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.import_batch_batch_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version character varying(64) NOT NULL,
    description character varying(255) NOT NULL,
    applied_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: user_session; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_session (
    session_token character varying(64) NOT NULL,
    user_id bigint NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at timestamp without time zone NOT NULL
);


--
-- Name: v_department_closure; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_department_closure AS
 WITH RECURSIVE department_tree(descendant_id, ancestor_id, depth) AS (
         SELECT dim_department.department_id,
            dim_department.department_id,
            0 AS "?column?"
           FROM public.dim_department
        UNION ALL
         SELECT tree.descendant_id,
            parent.parent_id,
            (tree.depth + 1)
           FROM (department_tree tree
             JOIN public.dim_department parent ON ((parent.department_id = tree.ancestor_id)))
          WHERE ((parent.parent_id IS NOT NULL) AND (tree.depth < 100))
        )
 SELECT descendant_id,
    ancestor_id,
    depth
   FROM department_tree;


--
-- Name: v_revenue_company_monthly_allocated; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_revenue_company_monthly_allocated AS
 WITH monthly_totals AS (
         SELECT min(fact_revenue_channel_monthly.monthly_revenue_id) AS source_id,
            fact_revenue_channel_monthly.year_month,
            sum(fact_revenue_channel_monthly.gross_amount_yuan) AS total_gross_amount_yuan,
            sum(fact_revenue_channel_monthly.refund_amount_yuan) AS total_refund_amount_yuan,
            max((fact_revenue_channel_monthly.source_workbook)::text) AS source_workbook,
            max((fact_revenue_channel_monthly.source_sheet)::text) AS source_sheet,
            min(fact_revenue_channel_monthly.source_row_no) AS source_row_no
           FROM public.fact_revenue_channel_monthly
          WHERE ((fact_revenue_channel_monthly.record_level)::text = 'total'::text)
          GROUP BY fact_revenue_channel_monthly.year_month
        ), monthly_channels AS (
         SELECT min(fact_revenue_channel_monthly.monthly_revenue_id) AS source_id,
            fact_revenue_channel_monthly.year_month,
            fact_revenue_channel_monthly.channel_id,
            max((fact_revenue_channel_monthly.source_name_raw)::text) AS source_name_raw,
            max((fact_revenue_channel_monthly.source_workbook)::text) AS source_workbook,
            max((fact_revenue_channel_monthly.source_sheet)::text) AS source_sheet,
            min(fact_revenue_channel_monthly.source_row_no) AS source_row_no,
            sum(fact_revenue_channel_monthly.gross_amount_yuan) AS original_gross_amount_yuan,
            sum(fact_revenue_channel_monthly.refund_amount_yuan) AS original_refund_amount_yuan
           FROM public.fact_revenue_channel_monthly
          WHERE (((fact_revenue_channel_monthly.record_level)::text = 'channel'::text) AND (fact_revenue_channel_monthly.channel_id IS NOT NULL))
          GROUP BY fact_revenue_channel_monthly.year_month, fact_revenue_channel_monthly.channel_id
        ), effective_monthly_channels AS (
         SELECT channel_row_1.source_id,
            channel_row_1.year_month,
            channel_row_1.channel_id,
            channel_row_1.source_name_raw,
            channel_row_1.source_workbook,
            channel_row_1.source_sheet,
            channel_row_1.source_row_no,
            channel_row_1.original_gross_amount_yuan,
            channel_row_1.original_refund_amount_yuan
           FROM monthly_channels channel_row_1
        UNION ALL
         SELECT total_row.source_id,
            total_row.year_month,
            NULL::bigint AS channel_id,
            '未归属'::text AS source_name_raw,
            total_row.source_workbook,
            total_row.source_sheet,
            total_row.source_row_no,
            total_row.total_gross_amount_yuan AS original_gross_amount_yuan,
            total_row.total_refund_amount_yuan AS original_refund_amount_yuan
           FROM monthly_totals total_row
          WHERE ((EXISTS ( SELECT 1
                   FROM monthly_channels channel_row_1
                  WHERE (channel_row_1.year_month = total_row.year_month))) IS FALSE)
        ), weighted_channels AS (
         SELECT channel_row_1.source_id,
            channel_row_1.year_month,
            channel_row_1.channel_id,
            channel_row_1.source_name_raw,
            channel_row_1.source_workbook,
            channel_row_1.source_sheet,
            channel_row_1.source_row_no,
            channel_row_1.original_gross_amount_yuan,
            channel_row_1.original_refund_amount_yuan,
            total_row.total_gross_amount_yuan,
            total_row.total_refund_amount_yuan,
            sum(channel_row_1.original_gross_amount_yuan) OVER (PARTITION BY channel_row_1.year_month) AS channel_gross_amount_yuan,
            sum(channel_row_1.original_refund_amount_yuan) OVER (PARTITION BY channel_row_1.year_month) AS channel_refund_amount_yuan,
            row_number() OVER (PARTITION BY channel_row_1.year_month ORDER BY channel_row_1.channel_id, channel_row_1.source_id) AS channel_rank,
            count(0) OVER (PARTITION BY channel_row_1.year_month) AS channel_count
           FROM (effective_monthly_channels channel_row_1
             JOIN monthly_totals total_row ON ((total_row.year_month = channel_row_1.year_month)))
        ), rounded_channels AS (
         SELECT weighted.source_id,
            weighted.year_month,
            weighted.channel_id,
            weighted.source_name_raw,
            weighted.source_workbook,
            weighted.source_sheet,
            weighted.source_row_no,
            weighted.original_gross_amount_yuan,
            weighted.original_refund_amount_yuan,
            weighted.total_gross_amount_yuan,
            weighted.total_refund_amount_yuan,
            weighted.channel_gross_amount_yuan,
            weighted.channel_refund_amount_yuan,
            weighted.channel_rank,
            weighted.channel_count,
            (round(
                CASE
                    WHEN (weighted.channel_gross_amount_yuan <> (0)::numeric) THEN ((weighted.total_gross_amount_yuan * weighted.original_gross_amount_yuan) / weighted.channel_gross_amount_yuan)
                    WHEN (weighted.channel_refund_amount_yuan <> (0)::numeric) THEN ((weighted.total_gross_amount_yuan * weighted.original_refund_amount_yuan) / weighted.channel_refund_amount_yuan)
                    ELSE (0)::numeric
                END, 2))::numeric(18,2) AS rounded_gross_amount_yuan,
            (round(
                CASE
                    WHEN (weighted.channel_refund_amount_yuan <> (0)::numeric) THEN ((weighted.total_refund_amount_yuan * weighted.original_refund_amount_yuan) / weighted.channel_refund_amount_yuan)
                    WHEN (weighted.channel_gross_amount_yuan <> (0)::numeric) THEN ((weighted.total_refund_amount_yuan * weighted.original_gross_amount_yuan) / weighted.channel_gross_amount_yuan)
                    ELSE (0)::numeric
                END, 2))::numeric(18,2) AS rounded_refund_amount_yuan
           FROM weighted_channels weighted
        ), allocated_channels AS (
         SELECT rounded.source_id,
            rounded.year_month,
            rounded.channel_id,
            rounded.source_name_raw,
            rounded.source_workbook,
            rounded.source_sheet,
            rounded.source_row_no,
            rounded.original_gross_amount_yuan,
            rounded.original_refund_amount_yuan,
            rounded.total_gross_amount_yuan,
            rounded.total_refund_amount_yuan,
            rounded.channel_gross_amount_yuan,
            rounded.channel_refund_amount_yuan,
            rounded.channel_rank,
            rounded.channel_count,
            rounded.rounded_gross_amount_yuan,
            rounded.rounded_refund_amount_yuan,
            (
                CASE
                    WHEN (rounded.channel_rank = rounded.channel_count) THEN (rounded.total_gross_amount_yuan - sum(
                    CASE
                        WHEN (rounded.channel_rank < rounded.channel_count) THEN rounded.rounded_gross_amount_yuan
                        ELSE (0)::numeric
                    END) OVER (PARTITION BY rounded.year_month))
                    ELSE rounded.rounded_gross_amount_yuan
                END)::numeric(18,2) AS allocated_gross_amount_yuan,
            (
                CASE
                    WHEN (rounded.channel_rank = rounded.channel_count) THEN (rounded.total_refund_amount_yuan - sum(
                    CASE
                        WHEN (rounded.channel_rank < rounded.channel_count) THEN rounded.rounded_refund_amount_yuan
                        ELSE (0)::numeric
                    END) OVER (PARTITION BY rounded.year_month))
                    ELSE rounded.rounded_refund_amount_yuan
                END)::numeric(18,2) AS allocated_refund_amount_yuan
           FROM rounded_channels rounded
        )
 SELECT allocated.source_id,
    allocated.year_month,
    to_date(concat(allocated.year_month, '-01'), 'YYYY-MM-DD'::text) AS stat_date,
    allocated.channel_id,
    COALESCE(channel_department.department_id, channel_department_alias.department_id) AS department_id,
    allocated.allocated_gross_amount_yuan AS gross_amount_yuan,
    allocated.allocated_refund_amount_yuan AS refund_amount_yuan,
    ((allocated.allocated_gross_amount_yuan - allocated.allocated_refund_amount_yuan))::numeric(18,2) AS net_amount_yuan,
    allocated.source_name_raw,
    allocated.source_workbook,
    allocated.source_sheet,
    allocated.source_row_no
   FROM (((allocated_channels allocated
     LEFT JOIN public.dim_channel channel_row ON ((channel_row.channel_id = allocated.channel_id)))
     LEFT JOIN public.dim_department channel_department ON (((channel_department.department_code)::text =
        CASE channel_row.channel_key
            WHEN 'online'::text THEN 'online-sales'::text
            WHEN 'south'::text THEN 'south-sales'::text
            WHEN 'east'::text THEN 'east-sales'::text
            WHEN 'agent'::text THEN 'agent-sales'::text
            ELSE NULL::text
        END)))
     LEFT JOIN public.dim_department channel_department_alias ON (((channel_department_alias.department_code)::text =
        CASE channel_row.channel_key
            WHEN 'south'::text THEN 'south-region'::text
            WHEN 'east'::text THEN 'east-region'::text
            ELSE NULL::text
        END)));


--
-- Name: v_revenue_monthly_effective_override; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_revenue_monthly_effective_override AS
 SELECT override_id,
    year_month,
    department_id,
    channel_id,
    recovered_amount_yuan,
    actual_opening_count,
    order_count,
    created_at,
    updated_at
   FROM public.fact_revenue_monthly_override override_row
  WHERE ((EXISTS ( SELECT 1
           FROM (public.fact_revenue_monthly_override ancestor_override
             JOIN public.v_department_closure closure ON (((closure.descendant_id = override_row.department_id) AND (closure.ancestor_id = ancestor_override.department_id) AND (closure.depth > 0))))
          WHERE (ancestor_override.year_month = override_row.year_month))) IS FALSE);


--
-- Name: v_revenue_gross_canonical; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_revenue_gross_canonical AS
 WITH reporting_clock AS (
         SELECT (((now() AT TIME ZONE 'utc'::text) + '08:00:00'::interval))::date AS today
        ), reporting_boundary AS (
         SELECT reporting_clock.today,
            to_char((reporting_clock.today - '1 day'::interval), 'YYYY-MM'::text) AS report_month
           FROM reporting_clock
        ), monthly_source_years AS (
         SELECT DISTINCT ("left"((monthly_row.year_month)::text, 4))::bigint AS source_year
           FROM (public.v_revenue_company_monthly_allocated monthly_row
             CROSS JOIN reporting_boundary boundary)
          WHERE ((monthly_row.year_month)::text <= boundary.report_month)
        ), order_source_years AS (
         SELECT DISTINCT (EXTRACT(year FROM order_row.stat_date))::integer AS source_year
           FROM (public.fact_revenue_order order_row
             CROSS JOIN reporting_boundary boundary)
          WHERE ((order_row.stat_date IS NOT NULL) AND (order_row.stat_date < boundary.today))
        )
 SELECT monthly_row.source_id,
    'company_monthly'::text AS source_kind,
    monthly_row.stat_date,
    monthly_row.department_id,
    monthly_row.channel_id,
    NULL::bigint AS staff_id,
    NULL::bigint AS version_id,
    'company_monthly'::character varying AS order_type,
    monthly_row.gross_amount_yuan AS recovered_amount_yuan,
    0 AS actual_opening_count,
    0 AS order_count,
        CASE
            WHEN (monthly_row.department_id IS NULL) THEN 'pending'::text
            ELSE 'dept_public'::text
        END AS ownership_level
   FROM (public.v_revenue_company_monthly_allocated monthly_row
     CROSS JOIN reporting_boundary boundary)
  WHERE ((monthly_row.year_month)::text <= boundary.report_month)
UNION ALL
 SELECT order_row.order_id AS source_id,
    'order'::text AS source_kind,
    order_row.stat_date,
    COALESCE(order_row.department_id, channel_department.department_id, channel_department_alias.department_id, staff.department_id) AS department_id,
    COALESCE(order_row.channel_id, staff_channel.channel_id) AS channel_id,
    order_row.staff_id,
    order_row.version_id,
    order_row.order_type,
    order_row.sales_amount_yuan AS recovered_amount_yuan,
    0 AS actual_opening_count,
    1 AS order_count,
    COALESCE(order_row.ownership_level, (
        CASE
            WHEN (COALESCE(order_row.department_id, channel_department.department_id, channel_department_alias.department_id, staff.department_id) IS NULL) THEN 'pending'::text
            WHEN (order_row.staff_id IS NOT NULL) THEN 'personal'::text
            ELSE 'dept_public'::text
        END)::character varying) AS ownership_level
   FROM (((((((public.fact_revenue_order order_row
     CROSS JOIN reporting_boundary boundary)
     LEFT JOIN public.dim_staff staff ON ((staff.staff_id = order_row.staff_id)))
     LEFT JOIN public.dim_channel staff_channel ON (((staff_channel.channel_key)::text = (staff.channel_key)::text)))
     LEFT JOIN public.dim_channel channel_row ON ((channel_row.channel_id = order_row.channel_id)))
     LEFT JOIN public.dim_department channel_department ON (((channel_department.department_code)::text =
        CASE COALESCE(channel_row.channel_key, staff_channel.channel_key)
            WHEN 'online'::text THEN 'online-sales'::text
            WHEN 'south'::text THEN 'south-sales'::text
            WHEN 'east'::text THEN 'east-sales'::text
            WHEN 'agent'::text THEN 'agent-sales'::text
            ELSE NULL::text
        END)))
     LEFT JOIN public.dim_department channel_department_alias ON (((channel_department_alias.department_code)::text =
        CASE COALESCE(channel_row.channel_key, staff_channel.channel_key)
            WHEN 'south'::text THEN 'south-region'::text
            WHEN 'east'::text THEN 'east-region'::text
            ELSE NULL::text
        END)))
     LEFT JOIN monthly_source_years monthly_year ON ((monthly_year.source_year = (EXTRACT(year FROM order_row.stat_date))::integer)))
  WHERE ((order_row.stat_date IS NOT NULL) AND (order_row.stat_date < boundary.today) AND (monthly_year.source_year IS NULL))
UNION ALL
 SELECT daily_row.id AS source_id,
    'daily'::text AS source_kind,
    daily_row.stat_date,
    COALESCE(daily_row.department_id, staff.department_id) AS department_id,
    daily_row.channel_id,
    daily_row.staff_id,
    daily_row.version_id,
    daily_row.order_type,
    daily_row.recovered_amount_yuan,
    daily_row.actual_opening_count,
    daily_row.order_count,
    COALESCE(daily_row.ownership_level, (
        CASE
            WHEN (COALESCE(daily_row.department_id, staff.department_id) IS NULL) THEN 'pending'::text
            WHEN (daily_row.staff_id IS NOT NULL) THEN 'personal'::text
            ELSE 'dept_public'::text
        END)::character varying) AS ownership_level
   FROM ((((public.fact_revenue_daily daily_row
     CROSS JOIN reporting_boundary boundary)
     LEFT JOIN public.dim_staff staff ON ((staff.staff_id = daily_row.staff_id)))
     LEFT JOIN monthly_source_years monthly_year ON ((monthly_year.source_year = (EXTRACT(year FROM daily_row.stat_date))::integer)))
     LEFT JOIN order_source_years order_year ON ((order_year.source_year = (EXTRACT(year FROM daily_row.stat_date))::integer)))
  WHERE ((daily_row.stat_date IS NOT NULL) AND (daily_row.stat_date < boundary.today) AND ((daily_row.order_type)::text <> 'manual_department'::text) AND (monthly_year.source_year IS NULL) AND (order_year.source_year IS NULL) AND ((EXISTS ( SELECT 1
           FROM (public.v_revenue_monthly_effective_override override_row
             JOIN public.v_department_closure closure ON (((closure.descendant_id = COALESCE(daily_row.department_id, staff.department_id)) AND (closure.ancestor_id = override_row.department_id))))
          WHERE (((override_row.year_month)::text = to_char((daily_row.stat_date)::timestamp with time zone, 'YYYY-MM'::text)) AND ((override_row.year_month)::text <= boundary.report_month)))) IS FALSE))
UNION ALL
 SELECT override_row.override_id AS source_id,
    'monthly_override'::text AS source_kind,
    to_date(concat(override_row.year_month, '-01'), 'YYYY-MM-DD'::text) AS stat_date,
    override_row.department_id,
    override_row.channel_id,
    NULL::bigint AS staff_id,
    NULL::bigint AS version_id,
    'manual_department'::character varying AS order_type,
    override_row.recovered_amount_yuan,
    override_row.actual_opening_count,
    override_row.order_count,
        CASE
            WHEN (override_row.department_id IS NULL) THEN 'pending'::text
            ELSE 'dept_public'::text
        END AS ownership_level
   FROM (((public.v_revenue_monthly_effective_override override_row
     CROSS JOIN reporting_boundary boundary)
     LEFT JOIN monthly_source_years monthly_year ON ((monthly_year.source_year = ("left"((override_row.year_month)::text, 4))::bigint)))
     LEFT JOIN order_source_years order_year ON ((order_year.source_year = ("left"((override_row.year_month)::text, 4))::bigint)))
  WHERE (((override_row.year_month)::text <= boundary.report_month) AND (monthly_year.source_year IS NULL) AND (order_year.source_year IS NULL));


--
-- Name: v_revenue_refund_canonical; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_revenue_refund_canonical AS
 WITH reporting_clock AS (
         SELECT (((now() AT TIME ZONE 'utc'::text) + '08:00:00'::interval))::date AS today
        ), reporting_boundary AS (
         SELECT reporting_clock.today,
            to_char((reporting_clock.today - '1 day'::interval), 'YYYY-MM'::text) AS report_month
           FROM reporting_clock
        ), monthly_source_years AS (
         SELECT DISTINCT ("left"((monthly_row.year_month)::text, 4))::bigint AS source_year
           FROM (public.v_revenue_company_monthly_allocated monthly_row
             CROSS JOIN reporting_boundary boundary)
          WHERE ((monthly_row.year_month)::text <= boundary.report_month)
        ), selected_source_refunds AS (
         SELECT monthly_row.year_month,
            monthly_row.channel_id,
            monthly_row.refund_amount_yuan,
            'monthly'::text AS source_kind
           FROM (public.v_revenue_company_monthly_allocated monthly_row
             CROSS JOIN reporting_boundary boundary)
          WHERE ((monthly_row.year_month)::text <= boundary.report_month)
        UNION ALL
         SELECT to_char((order_row.stat_date)::timestamp with time zone, 'YYYY-MM'::text) AS year_month,
            COALESCE(order_row.channel_id, staff_channel.channel_id) AS channel_id,
            sum(order_row.refund_amount_yuan) AS refund_amount_yuan,
            'order'::text AS source_kind
           FROM ((((public.fact_revenue_order order_row
             CROSS JOIN reporting_boundary boundary)
             LEFT JOIN public.dim_staff staff ON ((staff.staff_id = order_row.staff_id)))
             LEFT JOIN public.dim_channel staff_channel ON (((staff_channel.channel_key)::text = (staff.channel_key)::text)))
             LEFT JOIN monthly_source_years monthly_year ON ((monthly_year.source_year = (EXTRACT(year FROM order_row.stat_date))::integer)))
          WHERE ((order_row.stat_date IS NOT NULL) AND (order_row.stat_date < boundary.today) AND (monthly_year.source_year IS NULL))
          GROUP BY (to_char((order_row.stat_date)::timestamp with time zone, 'YYYY-MM'::text)), COALESCE(order_row.channel_id, staff_channel.channel_id)
        )
 SELECT cost_row.year_month,
    cost_row.channel_id,
    cost_row.refund_amount_yuan,
    'cost'::text AS source_kind
   FROM (public.biz_channel_cost_monthly cost_row
     CROSS JOIN reporting_boundary boundary)
  WHERE ((cost_row.refund_amount_yuan IS NOT NULL) AND ((cost_row.year_month)::text <= boundary.report_month))
UNION ALL
 SELECT source_row.year_month,
    source_row.channel_id,
    source_row.refund_amount_yuan,
    source_row.source_kind
   FROM selected_source_refunds source_row
  WHERE ((EXISTS ( SELECT 1
           FROM public.biz_channel_cost_monthly cost_row
          WHERE ((cost_row.year_month = source_row.year_month) AND (NOT (cost_row.channel_id IS DISTINCT FROM source_row.channel_id)) AND (cost_row.refund_amount_yuan IS NOT NULL)))) IS FALSE);


--
-- Name: v_target_monthly_effective; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_target_monthly_effective AS
 SELECT target_id,
    year_month,
    department_id,
    staff_id,
    channel_id,
    target_amount_yuan,
    target_opening_count,
    target_order_count
   FROM public.biz_target_monthly target_row
  WHERE ((staff_id IS NULL) AND (department_id IS NOT NULL) AND ((EXISTS ( SELECT 1
           FROM (public.biz_target_monthly ancestor_target
             JOIN public.v_department_closure closure ON (((closure.descendant_id = target_row.department_id) AND (closure.ancestor_id = ancestor_target.department_id) AND (closure.depth > 0))))
          WHERE ((ancestor_target.year_month = target_row.year_month) AND (ancestor_target.staff_id IS NULL) AND ((ancestor_target.target_amount_yuan <> (0)::numeric) OR (ancestor_target.target_opening_count <> 0) OR (ancestor_target.target_order_count <> 0))))) IS FALSE));


--
-- Data for Name: admin_audit_log; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.admin_audit_log (audit_id, actor_user_id, target_user_id, action_type, status, target_type, target_id, metadata_json, error_summary, created_at) FROM stdin;
\.


--
-- Data for Name: biz_channel_cost_monthly; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.biz_channel_cost_monthly (cost_id, year_month, channel_id, operations_amount_yuan, labor_amount_yuan, investment_amount_yuan, refund_amount_yuan) FROM stdin;
\.


--
-- Data for Name: biz_delivery_target_monthly; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.biz_delivery_target_monthly (delivery_target_id, year_month, department_id, engineer_id, target_count) FROM stdin;
\.


--
-- Data for Name: biz_target_monthly; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.biz_target_monthly (target_id, year_month, department_id, staff_id, channel_id, version_id, target_amount_yuan, target_opening_count, target_order_count) FROM stdin;
\.


--
-- Data for Name: business_daily_change_item; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.business_daily_change_item (item_id, change_set_id, dataset_key, record_uid, action, record_date, before_version, after_version, before_hash, after_hash, before_json, after_json, superseded_at, superseded_source, superseded_by_actor_user_id, superseded_by_audit_id) FROM stdin;
\.


--
-- Data for Name: business_daily_change_set; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.business_daily_change_set (change_set_id, request_id, request_key, actor_user_id, kind, reason, origin_change_set_id, row_count, created_at, undo_expires_at, reverted_by_change_set_id, reverted_at, superseded_at, superseded_source, superseded_by_actor_user_id, superseded_by_audit_id, payload_purged_at, metadata_json) FROM stdin;
\.


--
-- Data for Name: business_daily_record_head; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.business_daily_record_head (dataset_key, record_uid, authority_scope, version, is_deleted, current_hash, last_change_set_id, last_source, updated_at) FROM stdin;
\.


--
-- Data for Name: dim_channel; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dim_channel (channel_id, channel_key, channel_name, parent_id, zone_name, city_list_json, is_enabled) FROM stdin;
3013	online	线上	\N	\N	\N	1
3014	agent	代理	\N	\N	\N	1
3015	south	华南线下	\N	\N	\N	1
3016	east	华东线下	\N	\N	\N	1
\.


--
-- Data for Name: dim_channel_source; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dim_channel_source (source_id, source_code, source_name, channel_id, is_excluded) FROM stdin;
\.


--
-- Data for Name: dim_compute_level; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dim_compute_level (level, level_name, sort_order) FROM stdin;
1	个人版	10
2	试用版	20
3	企业版	30
4	旗舰版	40
5	免费版	50
6	卓越版	60
7	创世版	70
8	至尊版ultra	80
9	启航版	90
10	定制尊享版	100
\.


--
-- Data for Name: dim_customer; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dim_customer (customer_id, customer_code, canonical_name, normalized_name, is_enabled, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: dim_customer_alias; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dim_customer_alias (alias_id, customer_id, alias_name, normalized_name, created_at) FROM stdin;
\.


--
-- Data for Name: dim_department; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dim_department (department_id, department_code, department_name, parent_id, sort_order, is_enabled) FROM stdin;
1001	headquarters	成都福客人工智能	\N	0	1
1002	online-sales	线上销售部	1001	10	1
1003	offline-sales	线下销售部	1001	20	1
1004	south-sales	华南战区	1003	30	1
1005	east-sales	华东战区	1003	40	1
1006	agent-sales	代理渠道部	1001	50	1
1099	paused-team	历史停用团队	1001	60	0
\.


--
-- Data for Name: dim_product_version; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dim_product_version (version_id, version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled) FROM stdin;
5025	may-ddb573c119c6	启航版	0.00	主版本	999	0	1
5026	may-83f1ad46ffe2	创世版	0.00	主版本	999	0	1
5027	may-19dff624d746	卓越版	0.00	主版本	999	0	1
5028	may-de486922d0df	升级启航版	0.00	主版本	999	0	1
5029	may-0f79be80be45	充值算力	0.00	增购包	999	0	1
5030	may-8018312fbc0c	启航版分期	0.00	主版本	999	0	1
5031	may-3f1936d768c4	补差价卓越版	0.00	主版本	999	0	1
5032	may-b2551d013e6f	升级卓越版	0.00	主版本	999	0	1
5033	may-d775c1a7754c	定制尊享版	0.00	主版本	999	0	1
5034	may-82ad75fe301c	卓越	0.00	主版本	999	0	1
5035	may-592345decff0	算力充值	0.00	增购包	999	0	1
5036	may-468ee1fd615b	启航班	0.00	主版本	999	0	1
5037	may-3d722f362704	定制版	0.00	主版本	999	0	1
5038	trial	试用版	299.00	trial	998	1	1
5039	may-trial-version-768708dd34f35bb6	试用	299.00	trial	998	1	1
5040	june-fff32c676cd4	启航版+算力充值	0.00	增购包	999	0	1
5041	june-e5504177c621	算力包	0.00	增购包	999	0	1
5042	june-fba410a12873	卓越版+算力	0.00	增购包	999	0	1
5043	june-42e8905d2c43	定制启航版	0.00	主版本	999	0	1
5044	june-2985ac841dc3	启航版+算力	0.00	增购包	999	0	1
5045	june-744da384c7bd	启航	0.00	主版本	999	0	1
\.


--
-- Data for Name: dim_role; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dim_role (role_key, role_name, can_write_business_data, can_access_maintenance, can_manage_accounts, can_bulk_import, can_clear_data, created_at, updated_at) FROM stdin;
admin	管理员	1	1	0	0	0	2026-07-15 09:04:30	2026-07-17 09:47:52
ceo	CEO	1	1	1	1	1	2026-07-22 04:17:25	2026-07-22 04:17:25
employee	员工	0	0	0	0	0	2026-07-17 09:47:52	2026-07-17 09:47:52
super_admin	超级管理员	1	1	1	1	1	2026-07-17 09:47:52	2026-07-17 09:47:52
\.


--
-- Data for Name: dim_staff; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dim_staff (staff_id, staff_code, staff_name, department_id, channel_key, external_bi_user_id, is_sales, is_delivery, is_success, is_enabled) FROM stdin;
\.


--
-- Data for Name: dim_user; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dim_user (user_id, username, password_hash, display_name, staff_id, role, is_enabled, must_change_password, password_changed_at, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: fact_compute_customer_snapshot; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_compute_customer_snapshot (id, snapshot_date, phone, nick_name, level, sales_manager, customer_manager, deduct_points, pool_points, avg_ai_reply_rate, video_deduct_points, voc_deduct_points, synced_at) FROM stdin;
\.


--
-- Data for Name: fact_compute_customer_summary_period; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_compute_customer_summary_period (start_time, end_time, customer_num, customer_total, deduct_points, pool_points, avg_ai_reply_rate, new_customer_num, new_shop_num, video_deduct_points, voc_deduct_points, synced_at) FROM stdin;
\.


--
-- Data for Name: fact_compute_level_deduct_period; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_compute_level_deduct_period (start_time, end_time, level, deduct_points, synced_at) FROM stdin;
\.


--
-- Data for Name: fact_compute_platform_period; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_compute_platform_period (start_time, end_time, total_points, incr_points, deduct_points, reply_intercept_deduct_points, dialogue_test_deduct_points, synced_at) FROM stdin;
\.


--
-- Data for Name: fact_compute_usage_daily; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_compute_usage_daily (id, stat_date, usage_points, added_points, capacity_points, target_points, deduct_points, incr_points, pool_points, ocr_deduct_points, voc_deduct_points, video_deduct_points, reply_intercept_deduct_points, dialogue_test_deduct_points, synced_at) FROM stdin;
\.


--
-- Data for Name: fact_compute_usage_range_period; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_compute_usage_range_period (start_time, end_time, usage_range, customer_count, synced_at) FROM stdin;
\.


--
-- Data for Name: fact_customer_refund; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_customer_refund (refund_id, customer_name, customer_id, customer_name_normalized, refund_at, payment_at, refund_amount_yuan, sales_staff_id, sales_name_raw, manager_name_raw, sales_commission_deduction_yuan, manager_commission_deduction_yuan, data_origin, source_workbook, source_sheet, source_row_no, source_row_hash, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: fact_delivery_order; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_delivery_order (delivery_order_id, delivery_date, engineer_id, customer_name, order_price_yuan, knowledge_base_configured, record_uid, delivery_order_code) FROM stdin;
\.


--
-- Data for Name: fact_presale_trial; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_presale_trial (trial_id, trial_code, customer_code, customer_name, customer_id, channel_id, config_owner_id, account_opened_date, expected_version_id, purchased_version_id, expected_price_yuan, trial_start_date, base_expiry_date, current_expiry_date, total_extension_days, first_login_at, initialization_completed_at, product_sync_completed_at, script_supplement_completed_at, trial_completed_at, deal_at, cancelled_at, lost_at, actual_deal_amount_yuan, status, data_origin, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: fact_presale_trial_assignment; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_presale_trial_assignment (assignment_id, trial_id, channel_id, staff_id, assigned_at, ended_at, created_by, created_at) FROM stdin;
\.


--
-- Data for Name: fact_presale_trial_extension; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_presale_trial_extension (extension_id, trial_id, additional_days, previous_expiry_date, new_expiry_date, reason, requested_by, approved_by, created_by, request_key, approved_at, created_at) FROM stdin;
\.


--
-- Data for Name: fact_revenue_channel_monthly; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_revenue_channel_monthly (monthly_revenue_id, year_month, record_level, channel_id, source_name_raw, gross_amount_yuan, refund_amount_yuan, source_workbook, source_sheet, source_row_no, import_batch_id, source_row_hash, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: fact_revenue_daily; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_revenue_daily (id, stat_date, channel_id, staff_id, department_id, version_id, order_type, ownership_level, attribution_note, recovered_amount_yuan, actual_opening_count, order_count, record_uid) FROM stdin;
\.


--
-- Data for Name: fact_revenue_monthly_override; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_revenue_monthly_override (override_id, year_month, department_id, channel_id, recovered_amount_yuan, actual_opening_count, order_count, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: fact_version_sales_daily; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fact_version_sales_daily (id, stat_date, version_id, channel_id, units, recovered_amount_yuan, mom_rate, record_uid) FROM stdin;
\.


--
-- Data for Name: import_batch; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.import_batch (batch_id, module, file_name, total_rows, success_rows, failed_rows, created_at) FROM stdin;
\.


--
-- Data for Name: schema_migrations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.schema_migrations (version, description, applied_at) FROM stdin;
20260709_compute_token_usage	create_compute_token_usage_tables.sql	2026-07-16 06:19:11
20260713_cost_components	migrate_cost_components.sql	2026-07-15 09:41:45
20260714_database_integrity	统一有效目标、年度回款来源、月度事实完整性、渠道分摊、退款聚合、部门覆盖、自然唯一键及自增主键	2026-07-15 02:19:15
20260714_revenue_monthly	create_revenue_monthly_tables.sql	2026-07-15 09:41:45
20260714_self_operated_revenue	create_self_operated_revenue_tables.sql	2026-07-15 09:41:45
20260715_runtime_schema	20260715_runtime_schema.sql	2026-07-15 09:41:45
20260716_compute_customer_snapshot_level_key	20260716_compute_customer_snapshot_level_key.sql	2026-07-16 06:19:11
20260716_compute_usage_daily_upsert_key	20260716_compute_usage_daily_upsert_key.sql	2026-07-16 06:19:11
20260716_presale_trial_lifecycle	æ–°å¢žå”®å‰è¯•ç”¨ç”Ÿå‘½å‘¨æœŸã€è¡Œä¸ºã€é…ç½®å½’å±žåŠå»¶æœŸæµæ°´è¡¨	2026-07-17 06:13:57
20260717_account_system	20260717_account_system.sql	2026-07-17 09:47:52
20260717_customer_name_matching	20260717_customer_name_matching.sql	2026-07-20 03:39:03
20260717_operating_maintenance_health	20260717_operating_maintenance_health.sql	2026-07-17 09:47:52
20260717_presale_trial_customer_fields	migrate_presale_trial_customer_fields.sql	2026-07-17 09:47:52
20260717_remove_staff_targets	20260717_remove_staff_targets.sql	2026-07-17 09:54:54
20260717_revenue_reporting_cutoff	20260717_revenue_reporting_cutoff.sql	2026-07-17 09:47:52
20260717_target_effective_nonzero_ancestor	20260717_target_effective_nonzero_ancestor.sql	2026-07-17 08:58:53
20260720_daily_data_correction	20260720_daily_data_correction.sql	2026-07-20 16:13:48
20260723_compute_customer_identity	20260723_compute_customer_identity.sql	2026-07-23 00:00:00
20260721_customer_master_identity	20260721_customer_master_identity.sql	2026-07-22 02:06:23
20260723_crm_fxiaoke_sync	20260723_crm_fxiaoke_sync.sql	2026-07-23 15:40:00
20260724_crm_manual_sync_progress	20260724_crm_manual_sync_progress.sql	2026-07-24 00:00:00
20260721_data_maintenance_integrity	20260721_data_maintenance_integrity.sql	2026-07-22 02:06:23
20260721_drop_dead_tables	20260721_drop_dead_tables.sql	2026-07-20 17:33:05
20260721_drop_legacy_compute_tables	20260721_drop_legacy_compute_tables.sql	2026-07-20 17:33:05
20260721_revenue_fact_attribution	20260721_revenue_fact_attribution.sql	2026-07-22 02:06:23
20260721_revenue_ownership	20260721_revenue_ownership.sql	2026-07-22 02:06:23
20260721_revenue_ownership_annotation	20260721_revenue_ownership_annotation.sql	2026-07-22 02:06:23
20260721_user_staff_identity	20260721_user_staff_identity.sql	2026-07-22 02:06:23
20260722_ceo_admin_parity	20260722_ceo_admin_parity.sql	2026-07-22 04:17:25
20260722_ceo_role	20260722_ceo_role.sql	2026-07-22 04:17:25
20260722_drop_compute_target_table	20260722_drop_compute_target_table.sql	2026-07-22 03:37:05
20260724_super_admin_totp	20260724_super_admin_totp.sql	2026-07-24 10:00:00
20260727_totp_purge_pending_devices	20260727_totp_purge_pending_devices.sql	2026-07-27 10:00:00
20260728_current_customer_snapshot	20260728_current_customer_snapshot.sql	2026-07-28 10:00:00
\.


--
-- Data for Name: user_session; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.user_session (session_token, user_id, created_at, expires_at) FROM stdin;
\.


--
-- Name: admin_audit_log_audit_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.admin_audit_log_audit_id_seq', 8, true);


--
-- Name: biz_channel_cost_monthly_cost_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.biz_channel_cost_monthly_cost_id_seq', 500129, true);


--
-- Name: biz_delivery_target_monthly_delivery_target_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.biz_delivery_target_monthly_delivery_target_id_seq', 1, false);


--
-- Name: biz_labor_cost_monthly_labor_cost_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.biz_labor_cost_monthly_labor_cost_id_seq', 1, false);


--
-- Name: biz_target_monthly_target_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.biz_target_monthly_target_id_seq', 49, true);


--
-- Name: business_daily_change_item_item_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.business_daily_change_item_item_id_seq', 1, false);


--
-- Name: business_daily_change_set_change_set_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.business_daily_change_set_change_set_id_seq', 1, false);


--
-- Name: dim_channel_channel_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.dim_channel_channel_id_seq', 3016, true);


--
-- Name: dim_channel_source_source_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.dim_channel_source_source_id_seq', 1, false);


--
-- Name: dim_customer_alias_alias_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.dim_customer_alias_alias_id_seq', 697, true);


--
-- Name: dim_customer_customer_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.dim_customer_customer_id_seq', 699, true);


--
-- Name: dim_department_department_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.dim_department_department_id_seq', 1099, true);


--
-- Name: dim_product_version_version_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.dim_product_version_version_id_seq', 5046, true);


--
-- Name: dim_staff_staff_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.dim_staff_staff_id_seq', 2363, true);


--
-- Name: dim_user_user_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.dim_user_user_id_seq', 13, true);


--
-- Name: fact_compute_customer_snapshot_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_compute_customer_snapshot_id_seq', 43576, true);


--
-- Name: fact_compute_usage_daily_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_compute_usage_daily_id_seq', 321, true);


--
-- Name: fact_customer_refund_refund_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_customer_refund_refund_id_seq', 4, true);


--
-- Name: fact_delivery_order_delivery_order_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_delivery_order_delivery_order_id_seq', 1, false);


--
-- Name: fact_opening_account_daily_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_opening_account_daily_id_seq', 612, true);


--
-- Name: fact_presale_trial_assignment_assignment_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_presale_trial_assignment_assignment_id_seq', 1, false);


--
-- Name: fact_presale_trial_behavior_behavior_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_presale_trial_behavior_behavior_id_seq', 886, true);


--
-- Name: fact_presale_trial_extension_extension_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_presale_trial_extension_extension_id_seq', 1, false);


--
-- Name: fact_presale_trial_trial_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_presale_trial_trial_id_seq', 796, true);


--
-- Name: fact_renewal_daily_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_renewal_daily_id_seq', 1, false);


--
-- Name: fact_revenue_channel_monthly_monthly_revenue_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_revenue_channel_monthly_monthly_revenue_id_seq', 217, true);


--
-- Name: fact_revenue_daily_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_revenue_daily_id_seq', 204, true);


--
-- Name: fact_revenue_monthly_override_override_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_revenue_monthly_override_override_id_seq', 1, false);


--
-- Name: fact_revenue_order_order_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_revenue_order_order_id_seq', 2547, true);


--
-- Name: fact_version_sales_daily_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fact_version_sales_daily_id_seq', 145, true);


--
-- Name: import_batch_batch_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.import_batch_batch_id_seq', 20, true);


--
-- Name: admin_audit_log admin_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_audit_log
    ADD CONSTRAINT admin_audit_log_pkey PRIMARY KEY (audit_id);


--
-- Name: biz_channel_cost_monthly biz_channel_cost_monthly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_channel_cost_monthly
    ADD CONSTRAINT biz_channel_cost_monthly_pkey PRIMARY KEY (cost_id);


--
-- Name: biz_channel_cost_monthly biz_channel_cost_monthly_uq_channel_cost_month; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_channel_cost_monthly
    ADD CONSTRAINT biz_channel_cost_monthly_uq_channel_cost_month UNIQUE (year_month, channel_id);


--
-- Name: biz_delivery_target_monthly biz_delivery_target_monthly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_delivery_target_monthly
    ADD CONSTRAINT biz_delivery_target_monthly_pkey PRIMARY KEY (delivery_target_id);


--
-- Name: biz_delivery_target_monthly biz_delivery_target_monthly_uq_delivery_target_month_engineer; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_delivery_target_monthly
    ADD CONSTRAINT biz_delivery_target_monthly_uq_delivery_target_month_engineer UNIQUE (year_month, engineer_id);


--
-- Name: biz_labor_cost_monthly biz_labor_cost_monthly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_labor_cost_monthly
    ADD CONSTRAINT biz_labor_cost_monthly_pkey PRIMARY KEY (labor_cost_id);


--
-- Name: biz_labor_cost_monthly biz_labor_cost_monthly_uq_labor_cost_month_type; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_labor_cost_monthly
    ADD CONSTRAINT biz_labor_cost_monthly_uq_labor_cost_month_type UNIQUE (year_month, cost_type);


--
-- Name: biz_target_monthly biz_target_monthly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_target_monthly
    ADD CONSTRAINT biz_target_monthly_pkey PRIMARY KEY (target_id);


--
-- Name: biz_target_monthly biz_target_monthly_uq_target_month_department; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_target_monthly
    ADD CONSTRAINT biz_target_monthly_uq_target_month_department UNIQUE (year_month, department_target_scope_id);


--
-- Name: business_daily_change_item business_daily_change_item_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_item
    ADD CONSTRAINT business_daily_change_item_pkey PRIMARY KEY (item_id);


--
-- Name: business_daily_change_item business_daily_change_item_uq_daily_change_item_record; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_item
    ADD CONSTRAINT business_daily_change_item_uq_daily_change_item_record UNIQUE (change_set_id, dataset_key, record_uid);


--
-- Name: business_daily_change_request business_daily_change_request_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_request
    ADD CONSTRAINT business_daily_change_request_pkey PRIMARY KEY (request_id);


--
-- Name: business_daily_change_request business_daily_change_request_uq_daily_request_actor_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_request
    ADD CONSTRAINT business_daily_change_request_uq_daily_request_actor_key UNIQUE (actor_user_id, request_key);


--
-- Name: business_daily_change_set business_daily_change_set_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_set
    ADD CONSTRAINT business_daily_change_set_pkey PRIMARY KEY (change_set_id);


--
-- Name: business_daily_change_set business_daily_change_set_uq_daily_change_set_actor_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_set
    ADD CONSTRAINT business_daily_change_set_uq_daily_change_set_actor_key UNIQUE (actor_user_id, request_key);


--
-- Name: business_daily_change_set business_daily_change_set_uq_daily_change_set_request; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_set
    ADD CONSTRAINT business_daily_change_set_uq_daily_change_set_request UNIQUE (request_id);


--
-- Name: business_daily_dataset_state business_daily_dataset_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_dataset_state
    ADD CONSTRAINT business_daily_dataset_state_pkey PRIMARY KEY (dataset_key, authority_scope);


--
-- Name: business_daily_record_head business_daily_record_head_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_record_head
    ADD CONSTRAINT business_daily_record_head_pkey PRIMARY KEY (dataset_key, record_uid);


--
-- Name: dim_channel dim_channel_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_channel
    ADD CONSTRAINT dim_channel_pkey PRIMARY KEY (channel_id);


--
-- Name: dim_channel_source dim_channel_source_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_channel_source
    ADD CONSTRAINT dim_channel_source_pkey PRIMARY KEY (source_id);


--
-- Name: dim_channel_source dim_channel_source_uq_dim_channel_source_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_channel_source
    ADD CONSTRAINT dim_channel_source_uq_dim_channel_source_code UNIQUE (source_code);


--
-- Name: dim_channel dim_channel_uq_dim_channel_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_channel
    ADD CONSTRAINT dim_channel_uq_dim_channel_key UNIQUE (channel_key);


--
-- Name: dim_compute_level dim_compute_level_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_compute_level
    ADD CONSTRAINT dim_compute_level_pkey PRIMARY KEY (level);


--
-- Name: dim_customer_alias dim_customer_alias_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_customer_alias
    ADD CONSTRAINT dim_customer_alias_pkey PRIMARY KEY (alias_id);


--
-- Name: dim_customer_alias dim_customer_alias_uq_dim_customer_alias_normalized_name; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_customer_alias
    ADD CONSTRAINT dim_customer_alias_uq_dim_customer_alias_normalized_name UNIQUE (normalized_name);


--
-- Name: dim_customer dim_customer_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_customer
    ADD CONSTRAINT dim_customer_pkey PRIMARY KEY (customer_id);


--
-- Name: dim_customer dim_customer_uq_dim_customer_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_customer
    ADD CONSTRAINT dim_customer_uq_dim_customer_code UNIQUE (customer_code);


--
-- Name: dim_department dim_department_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_department
    ADD CONSTRAINT dim_department_pkey PRIMARY KEY (department_id);


--
-- Name: dim_department dim_department_uq_dim_department_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_department
    ADD CONSTRAINT dim_department_uq_dim_department_code UNIQUE (department_code);


--
-- Name: dim_product_version dim_product_version_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_product_version
    ADD CONSTRAINT dim_product_version_pkey PRIMARY KEY (version_id);


--
-- Name: dim_product_version dim_product_version_uq_dim_product_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_product_version
    ADD CONSTRAINT dim_product_version_uq_dim_product_version_key UNIQUE (version_key);


--
-- Name: dim_role dim_role_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_role
    ADD CONSTRAINT dim_role_pkey PRIMARY KEY (role_key);


--
-- Name: dim_sales_alias dim_sales_alias_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_sales_alias
    ADD CONSTRAINT dim_sales_alias_pkey PRIMARY KEY (alias_id);


--
-- Name: dim_staff dim_staff_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_staff
    ADD CONSTRAINT dim_staff_pkey PRIMARY KEY (staff_id);


--
-- Name: dim_staff dim_staff_uq_dim_staff_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_staff
    ADD CONSTRAINT dim_staff_uq_dim_staff_code UNIQUE (staff_code);


--
-- Name: dim_user dim_user_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_user
    ADD CONSTRAINT dim_user_pkey PRIMARY KEY (user_id);


--
-- Name: dim_user dim_user_uq_dim_user_staff_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_user
    ADD CONSTRAINT dim_user_uq_dim_user_staff_id UNIQUE (staff_id);


--
-- Name: dim_user dim_user_uq_user_username; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_user
    ADD CONSTRAINT dim_user_uq_user_username UNIQUE (username);


--
-- Name: fact_compute_customer_snapshot fact_compute_customer_snapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_compute_customer_snapshot
    ADD CONSTRAINT fact_compute_customer_snapshot_pkey PRIMARY KEY (id);


--
-- Name: fact_compute_customer_snapshot fact_compute_customer_snapshot_uniq_snapshot_customer_level; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_compute_customer_snapshot
    ADD CONSTRAINT fact_compute_customer_snapshot_uniq_snapshot_customer_level UNIQUE (snapshot_date, phone, nick_name, level);


--
-- Name: fact_compute_customer_summary_period fact_compute_customer_summary_period_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_compute_customer_summary_period
    ADD CONSTRAINT fact_compute_customer_summary_period_pkey PRIMARY KEY (start_time, end_time);


--
-- Name: fact_compute_level_deduct_period fact_compute_level_deduct_period_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_compute_level_deduct_period
    ADD CONSTRAINT fact_compute_level_deduct_period_pkey PRIMARY KEY (start_time, end_time, level);


--
-- Name: fact_compute_platform_period fact_compute_platform_period_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_compute_platform_period
    ADD CONSTRAINT fact_compute_platform_period_pkey PRIMARY KEY (start_time, end_time);


--
-- Name: fact_compute_usage_daily fact_compute_usage_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_compute_usage_daily
    ADD CONSTRAINT fact_compute_usage_daily_pkey PRIMARY KEY (id);


--
-- Name: fact_compute_usage_daily fact_compute_usage_daily_uniq_stat_date; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_compute_usage_daily
    ADD CONSTRAINT fact_compute_usage_daily_uniq_stat_date UNIQUE (stat_date);


--
-- Name: fact_compute_usage_range_period fact_compute_usage_range_period_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_compute_usage_range_period
    ADD CONSTRAINT fact_compute_usage_range_period_pkey PRIMARY KEY (start_time, end_time, usage_range);


--
-- Name: fact_current_customer_deal fact_current_customer_deal_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_current_customer_deal
    ADD CONSTRAINT fact_current_customer_deal_pkey PRIMARY KEY (id);


--
-- Name: fact_current_customer_snapshot fact_current_customer_snapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_current_customer_snapshot
    ADD CONSTRAINT fact_current_customer_snapshot_pkey PRIMARY KEY (id);


--
-- Name: fact_customer_refund fact_customer_refund_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_customer_refund
    ADD CONSTRAINT fact_customer_refund_pkey PRIMARY KEY (refund_id);


--
-- Name: fact_customer_refund fact_customer_refund_uk_customer_refund_source_hash; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_customer_refund
    ADD CONSTRAINT fact_customer_refund_uk_customer_refund_source_hash UNIQUE (source_row_hash);


--
-- Name: fact_delivery_order fact_delivery_order_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_delivery_order
    ADD CONSTRAINT fact_delivery_order_pkey PRIMARY KEY (delivery_order_id);


--
-- Name: fact_delivery_order fact_delivery_order_uq_fact_delivery_order_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_delivery_order
    ADD CONSTRAINT fact_delivery_order_uq_fact_delivery_order_code UNIQUE (delivery_order_code);


--
-- Name: fact_delivery_order fact_delivery_order_uq_fact_delivery_order_record_uid; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_delivery_order
    ADD CONSTRAINT fact_delivery_order_uq_fact_delivery_order_record_uid UNIQUE (record_uid);


--
-- Name: fact_opening_account_daily fact_opening_account_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_opening_account_daily
    ADD CONSTRAINT fact_opening_account_daily_pkey PRIMARY KEY (id);


--
-- Name: fact_opening_account_daily fact_opening_account_daily_uq_fact_opening_daily_record_uid; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_opening_account_daily
    ADD CONSTRAINT fact_opening_account_daily_uq_fact_opening_daily_record_uid UNIQUE (record_uid);


--
-- Name: fact_presale_trial_assignment fact_presale_trial_assignment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_assignment
    ADD CONSTRAINT fact_presale_trial_assignment_pkey PRIMARY KEY (assignment_id);


--
-- Name: fact_presale_trial_assignment fact_presale_trial_assignment_uk_presale_assignment_event; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_assignment
    ADD CONSTRAINT fact_presale_trial_assignment_uk_presale_assignment_event UNIQUE (trial_id, staff_id, assigned_at);


--
-- Name: fact_presale_trial_behavior fact_presale_trial_behavior_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_behavior
    ADD CONSTRAINT fact_presale_trial_behavior_pkey PRIMARY KEY (behavior_id);


--
-- Name: fact_presale_trial_behavior fact_presale_trial_behavior_uk_presale_behavior_event; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_behavior
    ADD CONSTRAINT fact_presale_trial_behavior_uk_presale_behavior_event UNIQUE (trial_id, behavior_type, behavior_at);


--
-- Name: fact_presale_trial_extension fact_presale_trial_extension_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_extension
    ADD CONSTRAINT fact_presale_trial_extension_pkey PRIMARY KEY (extension_id);


--
-- Name: fact_presale_trial_extension fact_presale_trial_extension_uk_presale_extension_request; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_extension
    ADD CONSTRAINT fact_presale_trial_extension_uk_presale_extension_request UNIQUE (request_key);


--
-- Name: fact_presale_trial fact_presale_trial_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial
    ADD CONSTRAINT fact_presale_trial_pkey PRIMARY KEY (trial_id);


--
-- Name: fact_presale_trial fact_presale_trial_uk_presale_trial_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial
    ADD CONSTRAINT fact_presale_trial_uk_presale_trial_code UNIQUE (trial_code);


--
-- Name: fact_renewal_daily fact_renewal_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_renewal_daily
    ADD CONSTRAINT fact_renewal_daily_pkey PRIMARY KEY (id);


--
-- Name: fact_renewal_daily fact_renewal_daily_uq_fact_renewal_daily_record_uid; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_renewal_daily
    ADD CONSTRAINT fact_renewal_daily_uq_fact_renewal_daily_record_uid UNIQUE (record_uid);


--
-- Name: fact_revenue_channel_monthly fact_revenue_channel_monthly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_channel_monthly
    ADD CONSTRAINT fact_revenue_channel_monthly_pkey PRIMARY KEY (monthly_revenue_id);


--
-- Name: fact_revenue_channel_monthly fact_revenue_channel_monthly_uk_revenue_monthly_source_hash; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_channel_monthly
    ADD CONSTRAINT fact_revenue_channel_monthly_uk_revenue_monthly_source_hash UNIQUE (source_row_hash);


--
-- Name: fact_revenue_channel_monthly fact_revenue_channel_monthly_uq_month_level_scope; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_channel_monthly
    ADD CONSTRAINT fact_revenue_channel_monthly_uq_month_level_scope UNIQUE (year_month, record_level, scope_channel_id);


--
-- Name: fact_revenue_daily fact_revenue_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_daily
    ADD CONSTRAINT fact_revenue_daily_pkey PRIMARY KEY (id);


--
-- Name: fact_revenue_daily fact_revenue_daily_uq_fact_revenue_daily_record_uid; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_daily
    ADD CONSTRAINT fact_revenue_daily_uq_fact_revenue_daily_record_uid UNIQUE (record_uid);


--
-- Name: fact_revenue_monthly_override fact_revenue_monthly_override_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_monthly_override
    ADD CONSTRAINT fact_revenue_monthly_override_pkey PRIMARY KEY (override_id);


--
-- Name: fact_revenue_monthly_override fact_revenue_monthly_override_uq_month_department; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_monthly_override
    ADD CONSTRAINT fact_revenue_monthly_override_uq_month_department UNIQUE (year_month, department_id);


--
-- Name: fact_revenue_order fact_revenue_order_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_order
    ADD CONSTRAINT fact_revenue_order_pkey PRIMARY KEY (order_id);


--
-- Name: fact_revenue_order fact_revenue_order_uk_revenue_order_source_row_hash; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_order
    ADD CONSTRAINT fact_revenue_order_uk_revenue_order_source_row_hash UNIQUE (source_row_hash);


--
-- Name: fact_revenue_order fact_revenue_order_uq_fact_revenue_order_order_no; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_order
    ADD CONSTRAINT fact_revenue_order_uq_fact_revenue_order_order_no UNIQUE (order_no);


--
-- Name: fact_revenue_order fact_revenue_order_uq_fact_revenue_order_record_uid; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_order
    ADD CONSTRAINT fact_revenue_order_uq_fact_revenue_order_record_uid UNIQUE (record_uid);


--
-- Name: fact_version_sales_daily fact_version_sales_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_version_sales_daily
    ADD CONSTRAINT fact_version_sales_daily_pkey PRIMARY KEY (id);


--
-- Name: fact_version_sales_daily fact_version_sales_daily_uq_fact_version_sales_daily_record_uid; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_version_sales_daily
    ADD CONSTRAINT fact_version_sales_daily_uq_fact_version_sales_daily_record_uid UNIQUE (record_uid);


--
-- Name: import_batch import_batch_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_batch
    ADD CONSTRAINT import_batch_pkey PRIMARY KEY (batch_id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: user_session user_session_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_session
    ADD CONSTRAINT user_session_pkey PRIMARY KEY (session_token);


--
-- Name: admin_audit_log_idx_admin_audit_actor_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX admin_audit_log_idx_admin_audit_actor_created ON public.admin_audit_log USING btree (actor_user_id, created_at);


--
-- Name: admin_audit_log_idx_admin_audit_target_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX admin_audit_log_idx_admin_audit_target_created ON public.admin_audit_log USING btree (target_user_id, created_at);


--
-- Name: biz_channel_cost_monthly_idx_channel_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_channel_cost_monthly_idx_channel_id ON public.biz_channel_cost_monthly USING btree (channel_id);


--
-- Name: biz_channel_cost_monthly_idx_year_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_channel_cost_monthly_idx_year_month ON public.biz_channel_cost_monthly USING btree (year_month);


--
-- Name: biz_delivery_target_monthly_idx_department_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_delivery_target_monthly_idx_department_id ON public.biz_delivery_target_monthly USING btree (department_id);


--
-- Name: biz_delivery_target_monthly_idx_engineer_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_delivery_target_monthly_idx_engineer_id ON public.biz_delivery_target_monthly USING btree (engineer_id);


--
-- Name: biz_delivery_target_monthly_idx_year_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_delivery_target_monthly_idx_year_month ON public.biz_delivery_target_monthly USING btree (year_month);


--
-- Name: biz_labor_cost_monthly_idx_department_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_labor_cost_monthly_idx_department_id ON public.biz_labor_cost_monthly USING btree (department_id);


--
-- Name: biz_labor_cost_monthly_idx_year_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_labor_cost_monthly_idx_year_month ON public.biz_labor_cost_monthly USING btree (year_month);


--
-- Name: biz_target_monthly_idx_channel_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_target_monthly_idx_channel_id ON public.biz_target_monthly USING btree (channel_id);


--
-- Name: biz_target_monthly_idx_department_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_target_monthly_idx_department_id ON public.biz_target_monthly USING btree (department_id);


--
-- Name: biz_target_monthly_idx_staff_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_target_monthly_idx_staff_id ON public.biz_target_monthly USING btree (staff_id);


--
-- Name: biz_target_monthly_idx_version_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_target_monthly_idx_version_id ON public.biz_target_monthly USING btree (version_id);


--
-- Name: biz_target_monthly_idx_year_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX biz_target_monthly_idx_year_month ON public.biz_target_monthly USING btree (year_month);


--
-- Name: business_daily_change_item_fk_superseded_actor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_daily_change_item_fk_superseded_actor ON public.business_daily_change_item USING btree (superseded_by_actor_user_id);


--
-- Name: business_daily_change_item_idx_daily_change_item_dataset_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_daily_change_item_idx_daily_change_item_dataset_date ON public.business_daily_change_item USING btree (dataset_key, record_date, change_set_id);


--
-- Name: business_daily_change_item_idx_daily_change_item_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_daily_change_item_idx_daily_change_item_pending ON public.business_daily_change_item USING btree (dataset_key, superseded_at, change_set_id);


--
-- Name: business_daily_change_request_idx_daily_request_change_set; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_daily_change_request_idx_daily_request_change_set ON public.business_daily_change_request USING btree (change_set_id);


--
-- Name: business_daily_change_request_idx_daily_request_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_daily_change_request_idx_daily_request_expiry ON public.business_daily_change_request USING btree (status, expires_at);


--
-- Name: business_daily_change_set_fk_daily_change_set_superseded_actor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_daily_change_set_fk_daily_change_set_superseded_actor ON public.business_daily_change_set USING btree (superseded_by_actor_user_id);


--
-- Name: business_daily_change_set_idx_daily_change_set_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_daily_change_set_idx_daily_change_set_created ON public.business_daily_change_set USING btree (created_at, change_set_id);


--
-- Name: business_daily_change_set_idx_daily_change_set_origin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_daily_change_set_idx_daily_change_set_origin ON public.business_daily_change_set USING btree (origin_change_set_id);


--
-- Name: business_daily_change_set_idx_daily_change_set_undo_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_daily_change_set_idx_daily_change_set_undo_expiry ON public.business_daily_change_set USING btree (undo_expires_at, payload_purged_at);


--
-- Name: business_daily_record_head_idx_daily_record_head_change_set; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_daily_record_head_idx_daily_record_head_change_set ON public.business_daily_record_head USING btree (last_change_set_id);


--
-- Name: dim_channel_idx_channel_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_channel_idx_channel_key ON public.dim_channel USING btree (channel_key);


--
-- Name: dim_channel_idx_parent_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_channel_idx_parent_id ON public.dim_channel USING btree (parent_id);


--
-- Name: dim_channel_source_idx_channel_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_channel_source_idx_channel_id ON public.dim_channel_source USING btree (channel_id);


--
-- Name: dim_channel_source_idx_source_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_channel_source_idx_source_code ON public.dim_channel_source USING btree (source_code);


--
-- Name: dim_customer_alias_idx_dim_customer_alias_customer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_customer_alias_idx_dim_customer_alias_customer ON public.dim_customer_alias USING btree (customer_id);


--
-- Name: dim_customer_idx_dim_customer_enabled_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_customer_idx_dim_customer_enabled_name ON public.dim_customer USING btree (is_enabled, canonical_name);


--
-- Name: dim_customer_idx_dim_customer_normalized_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_customer_idx_dim_customer_normalized_name ON public.dim_customer USING btree (normalized_name);


--
-- Name: dim_department_idx_department_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_department_idx_department_code ON public.dim_department USING btree (department_code);


--
-- Name: dim_department_idx_parent_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_department_idx_parent_id ON public.dim_department USING btree (parent_id);


--
-- Name: dim_product_version_idx_version_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_product_version_idx_version_key ON public.dim_product_version USING btree (version_key);


--
-- Name: dim_staff_idx_channel_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_staff_idx_channel_key ON public.dim_staff USING btree (channel_key);


--
-- Name: dim_staff_idx_department_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_staff_idx_department_id ON public.dim_staff USING btree (department_id);


--
-- Name: dim_staff_idx_external_bi_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_staff_idx_external_bi_user_id ON public.dim_staff USING btree (external_bi_user_id);


--
-- Name: dim_staff_idx_staff_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_staff_idx_staff_code ON public.dim_staff USING btree (staff_code);


--
-- Name: dim_user_fk_dim_user_role; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dim_user_fk_dim_user_role ON public.dim_user USING btree (role);


--
-- Name: fact_compute_customer_snapshot_idx_customer_manager; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_customer_snapshot_idx_customer_manager ON public.fact_compute_customer_snapshot USING btree (customer_manager);


--
-- Name: fact_compute_customer_snapshot_idx_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_customer_snapshot_idx_level ON public.fact_compute_customer_snapshot USING btree (level);


--
-- Name: fact_compute_customer_snapshot_idx_sales_manager; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_customer_snapshot_idx_sales_manager ON public.fact_compute_customer_snapshot USING btree (sales_manager);


--
-- Name: fact_compute_customer_snapshot_idx_snapshot_date_deduct; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_customer_snapshot_idx_snapshot_date_deduct ON public.fact_compute_customer_snapshot USING btree (snapshot_date, deduct_points);


--
-- Name: fact_compute_customer_summary_period_idx_synced_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_customer_summary_period_idx_synced_at ON public.fact_compute_customer_summary_period USING btree (synced_at);


--
-- Name: fact_compute_level_deduct_period_idx_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_level_deduct_period_idx_level ON public.fact_compute_level_deduct_period USING btree (level);


--
-- Name: fact_compute_level_deduct_period_idx_synced_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_level_deduct_period_idx_synced_at ON public.fact_compute_level_deduct_period USING btree (synced_at);


--
-- Name: fact_compute_platform_period_idx_synced_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_platform_period_idx_synced_at ON public.fact_compute_platform_period USING btree (synced_at);


--
-- Name: fact_compute_usage_daily_idx_stat_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_usage_daily_idx_stat_date ON public.fact_compute_usage_daily USING btree (stat_date);


--
-- Name: fact_compute_usage_daily_idx_synced_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_usage_daily_idx_synced_at ON public.fact_compute_usage_daily USING btree (synced_at);


--
-- Name: fact_compute_usage_range_period_idx_synced_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_compute_usage_range_period_idx_synced_at ON public.fact_compute_usage_range_period USING btree (synced_at);


--
-- Name: fact_customer_refund_idx_customer_refund_customer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_customer_refund_idx_customer_refund_customer ON public.fact_customer_refund USING btree (customer_id);


--
-- Name: fact_customer_refund_idx_customer_refund_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_customer_refund_idx_customer_refund_date ON public.fact_customer_refund USING btree (refund_at);


--
-- Name: fact_customer_refund_idx_customer_refund_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_customer_refund_idx_customer_refund_name ON public.fact_customer_refund USING btree (customer_name_normalized);


--
-- Name: fact_customer_refund_idx_customer_refund_sales; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_customer_refund_idx_customer_refund_sales ON public.fact_customer_refund USING btree (sales_staff_id);


--
-- Name: fact_delivery_order_idx_engineer_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_delivery_order_idx_engineer_id ON public.fact_delivery_order USING btree (engineer_id);


--
-- Name: fact_opening_account_daily_idx_channel_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_opening_account_daily_idx_channel_id ON public.fact_opening_account_daily USING btree (channel_id);


--
-- Name: fact_opening_account_daily_idx_staff_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_opening_account_daily_idx_staff_id ON public.fact_opening_account_daily USING btree (staff_id);


--
-- Name: fact_opening_account_daily_idx_stat_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_opening_account_daily_idx_stat_date ON public.fact_opening_account_daily USING btree (stat_date);


--
-- Name: fact_opening_account_daily_uq_fact_opening_daily_business_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fact_opening_account_daily_uq_fact_opening_daily_business_key ON public.fact_opening_account_daily USING btree (stat_date, ((channel_id IS NULL)), COALESCE(channel_id, (0)::bigint), ((staff_id IS NULL)), COALESCE(staff_id, (0)::bigint), ((opening_metric_type IS NULL)), COALESCE(opening_metric_type, ''::character varying));


--
-- Name: fact_presale_trial_assignment_idx_channel_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_assignment_idx_channel_time ON public.fact_presale_trial_assignment USING btree (channel_id, assigned_at);


--
-- Name: fact_presale_trial_assignment_idx_presale_assignment_staff_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_assignment_idx_presale_assignment_staff_time ON public.fact_presale_trial_assignment USING btree (staff_id, assigned_at);


--
-- Name: fact_presale_trial_behavior_idx_presale_behavior_time_trial; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_behavior_idx_presale_behavior_time_trial ON public.fact_presale_trial_behavior USING btree (behavior_at, trial_id);


--
-- Name: fact_presale_trial_extension_idx_presale_extension_trial_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_extension_idx_presale_extension_trial_time ON public.fact_presale_trial_extension USING btree (trial_id, approved_at);


--
-- Name: fact_presale_trial_fk_presale_trial_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_fk_presale_trial_version ON public.fact_presale_trial USING btree (expected_version_id);


--
-- Name: fact_presale_trial_idx_presale_trial_channel_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_idx_presale_trial_channel_start ON public.fact_presale_trial USING btree (channel_id, trial_start_date);


--
-- Name: fact_presale_trial_idx_presale_trial_customer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_idx_presale_trial_customer ON public.fact_presale_trial USING btree (customer_code);


--
-- Name: fact_presale_trial_idx_presale_trial_customer_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_idx_presale_trial_customer_id ON public.fact_presale_trial USING btree (customer_id);


--
-- Name: fact_presale_trial_idx_presale_trial_deal; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_idx_presale_trial_deal ON public.fact_presale_trial USING btree (deal_at);


--
-- Name: fact_presale_trial_idx_presale_trial_owner_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_idx_presale_trial_owner_status ON public.fact_presale_trial USING btree (config_owner_id, status);


--
-- Name: fact_presale_trial_idx_presale_trial_purchased_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_idx_presale_trial_purchased_version ON public.fact_presale_trial USING btree (purchased_version_id);


--
-- Name: fact_presale_trial_idx_presale_trial_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_idx_presale_trial_start ON public.fact_presale_trial USING btree (trial_start_date);


--
-- Name: fact_presale_trial_idx_presale_trial_status_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_presale_trial_idx_presale_trial_status_expiry ON public.fact_presale_trial USING btree (status, current_expiry_date);


--
-- Name: fact_renewal_daily_idx_channel_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_renewal_daily_idx_channel_id ON public.fact_renewal_daily USING btree (channel_id);


--
-- Name: fact_renewal_daily_idx_stat_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_renewal_daily_idx_stat_date ON public.fact_renewal_daily USING btree (stat_date);


--
-- Name: fact_renewal_daily_idx_version_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_renewal_daily_idx_version_id ON public.fact_renewal_daily USING btree (version_id);


--
-- Name: fact_renewal_daily_uq_fact_renewal_daily_business_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fact_renewal_daily_uq_fact_renewal_daily_business_key ON public.fact_renewal_daily USING btree (stat_date, ((channel_id IS NULL)), COALESCE(channel_id, (0)::bigint), ((version_id IS NULL)), COALESCE(version_id, (0)::bigint));


--
-- Name: fact_revenue_channel_monthly_idx_revenue_monthly_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_channel_monthly_idx_revenue_monthly_batch ON public.fact_revenue_channel_monthly USING btree (import_batch_id);


--
-- Name: fact_revenue_channel_monthly_idx_revenue_monthly_channel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_channel_monthly_idx_revenue_monthly_channel ON public.fact_revenue_channel_monthly USING btree (channel_id);


--
-- Name: fact_revenue_channel_monthly_idx_revenue_monthly_month_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_channel_monthly_idx_revenue_monthly_month_level ON public.fact_revenue_channel_monthly USING btree (year_month, record_level);


--
-- Name: fact_revenue_daily_idx_channel_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_daily_idx_channel_id ON public.fact_revenue_daily USING btree (channel_id);


--
-- Name: fact_revenue_daily_idx_revenue_daily_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_daily_idx_revenue_daily_department ON public.fact_revenue_daily USING btree (department_id);


--
-- Name: fact_revenue_daily_idx_revenue_daily_manual_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_daily_idx_revenue_daily_manual_lookup ON public.fact_revenue_daily USING btree (order_type, department_id, stat_date);


--
-- Name: fact_revenue_daily_idx_revenue_daily_ownership; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_daily_idx_revenue_daily_ownership ON public.fact_revenue_daily USING btree (ownership_level);


--
-- Name: fact_revenue_daily_idx_staff_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_daily_idx_staff_id ON public.fact_revenue_daily USING btree (staff_id);


--
-- Name: fact_revenue_daily_idx_stat_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_daily_idx_stat_date ON public.fact_revenue_daily USING btree (stat_date);


--
-- Name: fact_revenue_daily_idx_version_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_daily_idx_version_id ON public.fact_revenue_daily USING btree (version_id);


--
-- Name: fact_revenue_daily_uq_fact_revenue_daily_business_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fact_revenue_daily_uq_fact_revenue_daily_business_key ON public.fact_revenue_daily USING btree (stat_date, ((channel_id IS NULL)), COALESCE(channel_id, (0)::bigint), ((staff_id IS NULL)), COALESCE(staff_id, (0)::bigint), ((department_id IS NULL)), COALESCE(department_id, (0)::bigint), ((version_id IS NULL)), COALESCE(version_id, (0)::bigint), order_type);


--
-- Name: fact_revenue_monthly_override_fk_revenue_override_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_monthly_override_fk_revenue_override_department ON public.fact_revenue_monthly_override USING btree (department_id);


--
-- Name: fact_revenue_monthly_override_idx_revenue_override_channel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_monthly_override_idx_revenue_override_channel ON public.fact_revenue_monthly_override USING btree (channel_id);


--
-- Name: fact_revenue_order_idx_revenue_order_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_batch ON public.fact_revenue_order USING btree (import_batch_id);


--
-- Name: fact_revenue_order_idx_revenue_order_channel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_channel ON public.fact_revenue_order USING btree (channel_id);


--
-- Name: fact_revenue_order_idx_revenue_order_channel_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_channel_source ON public.fact_revenue_order USING btree (channel_source_id);


--
-- Name: fact_revenue_order_idx_revenue_order_customer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_customer ON public.fact_revenue_order USING btree (customer_id);


--
-- Name: fact_revenue_order_idx_revenue_order_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_date ON public.fact_revenue_order USING btree (stat_date);


--
-- Name: fact_revenue_order_idx_revenue_order_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_department ON public.fact_revenue_order USING btree (department_id);


--
-- Name: fact_revenue_order_idx_revenue_order_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_month ON public.fact_revenue_order USING btree (year_month);


--
-- Name: fact_revenue_order_idx_revenue_order_no; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_no ON public.fact_revenue_order USING btree (order_no);


--
-- Name: fact_revenue_order_idx_revenue_order_ownership; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_ownership ON public.fact_revenue_order USING btree (ownership_level);


--
-- Name: fact_revenue_order_idx_revenue_order_staff; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_staff ON public.fact_revenue_order USING btree (staff_id);


--
-- Name: fact_revenue_order_idx_revenue_order_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_revenue_order_idx_revenue_order_version ON public.fact_revenue_order USING btree (version_id);


--
-- Name: fact_version_sales_daily_idx_channel_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_version_sales_daily_idx_channel_id ON public.fact_version_sales_daily USING btree (channel_id);


--
-- Name: fact_version_sales_daily_idx_stat_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_version_sales_daily_idx_stat_date ON public.fact_version_sales_daily USING btree (stat_date);


--
-- Name: fact_version_sales_daily_idx_version_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fact_version_sales_daily_idx_version_id ON public.fact_version_sales_daily USING btree (version_id);


--
-- Name: fact_version_sales_daily_uq_business_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fact_version_sales_daily_uq_business_key ON public.fact_version_sales_daily USING btree (stat_date, version_id, ((channel_id IS NULL)), COALESCE(channel_id, (0)::bigint));


--
-- Name: import_batch_idx_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX import_batch_idx_created_at ON public.import_batch USING btree (created_at);


--
-- Name: user_session_idx_user_session_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_session_idx_user_session_user ON public.user_session USING btree (user_id);


--
-- Name: business_daily_change_request trg_business_daily_change_request_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_business_daily_change_request_updated_at BEFORE UPDATE ON public.business_daily_change_request FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: business_daily_dataset_state trg_business_daily_dataset_state_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_business_daily_dataset_state_updated_at BEFORE UPDATE ON public.business_daily_dataset_state FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: business_daily_record_head trg_business_daily_record_head_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_business_daily_record_head_updated_at BEFORE UPDATE ON public.business_daily_record_head FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: dim_customer trg_dim_customer_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_dim_customer_updated_at BEFORE UPDATE ON public.dim_customer FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: dim_role trg_dim_role_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_dim_role_updated_at BEFORE UPDATE ON public.dim_role FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: dim_user trg_dim_user_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_dim_user_updated_at BEFORE UPDATE ON public.dim_user FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: fact_customer_refund trg_fact_customer_refund_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fact_customer_refund_updated_at BEFORE UPDATE ON public.fact_customer_refund FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: fact_presale_trial trg_fact_presale_trial_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fact_presale_trial_updated_at BEFORE UPDATE ON public.fact_presale_trial FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: fact_revenue_channel_monthly trg_fact_revenue_channel_monthly_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fact_revenue_channel_monthly_updated_at BEFORE UPDATE ON public.fact_revenue_channel_monthly FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: fact_revenue_monthly_override trg_fact_revenue_monthly_override_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fact_revenue_monthly_override_updated_at BEFORE UPDATE ON public.fact_revenue_monthly_override FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: fact_revenue_order trg_fact_revenue_order_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fact_revenue_order_updated_at BEFORE UPDATE ON public.fact_revenue_order FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: admin_audit_log fk_admin_audit_actor; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_audit_log
    ADD CONSTRAINT fk_admin_audit_actor FOREIGN KEY (actor_user_id) REFERENCES public.dim_user(user_id) ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: admin_audit_log fk_admin_audit_target; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_audit_log
    ADD CONSTRAINT fk_admin_audit_target FOREIGN KEY (target_user_id) REFERENCES public.dim_user(user_id) ON UPDATE RESTRICT ON DELETE SET NULL;


--
-- Name: biz_channel_cost_monthly fk_biz_channel_cost_monthly_channel_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_channel_cost_monthly
    ADD CONSTRAINT fk_biz_channel_cost_monthly_channel_id FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: biz_target_monthly fk_biz_target_monthly_channel_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_target_monthly
    ADD CONSTRAINT fk_biz_target_monthly_channel_id FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: biz_target_monthly fk_biz_target_monthly_department_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_target_monthly
    ADD CONSTRAINT fk_biz_target_monthly_department_id FOREIGN KEY (department_id) REFERENCES public.dim_department(department_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: biz_target_monthly fk_biz_target_monthly_staff_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_target_monthly
    ADD CONSTRAINT fk_biz_target_monthly_staff_id FOREIGN KEY (staff_id) REFERENCES public.dim_staff(staff_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: biz_target_monthly fk_biz_target_monthly_version_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_target_monthly
    ADD CONSTRAINT fk_biz_target_monthly_version_id FOREIGN KEY (version_id) REFERENCES public.dim_product_version(version_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_customer_refund fk_customer_refund_sales_staff; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_customer_refund
    ADD CONSTRAINT fk_customer_refund_sales_staff FOREIGN KEY (sales_staff_id) REFERENCES public.dim_staff(staff_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: business_daily_change_item fk_daily_change_item_set; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_item
    ADD CONSTRAINT fk_daily_change_item_set FOREIGN KEY (change_set_id) REFERENCES public.business_daily_change_set(change_set_id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: business_daily_change_item fk_daily_change_item_superseded_actor; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_item
    ADD CONSTRAINT fk_daily_change_item_superseded_actor FOREIGN KEY (superseded_by_actor_user_id) REFERENCES public.dim_user(user_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: business_daily_change_set fk_daily_change_set_actor; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_set
    ADD CONSTRAINT fk_daily_change_set_actor FOREIGN KEY (actor_user_id) REFERENCES public.dim_user(user_id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: business_daily_change_set fk_daily_change_set_superseded_actor; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_set
    ADD CONSTRAINT fk_daily_change_set_superseded_actor FOREIGN KEY (superseded_by_actor_user_id) REFERENCES public.dim_user(user_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: business_daily_change_request fk_daily_request_actor; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_daily_change_request
    ADD CONSTRAINT fk_daily_request_actor FOREIGN KEY (actor_user_id) REFERENCES public.dim_user(user_id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: dim_channel fk_dim_channel_parent_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_channel
    ADD CONSTRAINT fk_dim_channel_parent_id FOREIGN KEY (parent_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: dim_channel_source fk_dim_channel_source_channel_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_channel_source
    ADD CONSTRAINT fk_dim_channel_source_channel_id FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: dim_customer_alias fk_dim_customer_alias_customer; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_customer_alias
    ADD CONSTRAINT fk_dim_customer_alias_customer FOREIGN KEY (customer_id) REFERENCES public.dim_customer(customer_id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: dim_department fk_dim_department_parent_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_department
    ADD CONSTRAINT fk_dim_department_parent_id FOREIGN KEY (parent_id) REFERENCES public.dim_department(department_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: dim_staff fk_dim_staff_department_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_staff
    ADD CONSTRAINT fk_dim_staff_department_id FOREIGN KEY (department_id) REFERENCES public.dim_department(department_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: dim_user fk_dim_user_role; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_user
    ADD CONSTRAINT fk_dim_user_role FOREIGN KEY (role) REFERENCES public.dim_role(role_key) ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: dim_user fk_dim_user_staff; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dim_user
    ADD CONSTRAINT fk_dim_user_staff FOREIGN KEY (staff_id) REFERENCES public.dim_staff(staff_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_customer_refund fk_fact_customer_refund_customer; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_customer_refund
    ADD CONSTRAINT fk_fact_customer_refund_customer FOREIGN KEY (customer_id) REFERENCES public.dim_customer(customer_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_delivery_order fk_fact_delivery_order_engineer_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_delivery_order
    ADD CONSTRAINT fk_fact_delivery_order_engineer_id FOREIGN KEY (engineer_id) REFERENCES public.dim_staff(staff_id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: fact_opening_account_daily fk_fact_opening_account_daily_channel_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_opening_account_daily
    ADD CONSTRAINT fk_fact_opening_account_daily_channel_id FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_opening_account_daily fk_fact_opening_account_daily_staff_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_opening_account_daily
    ADD CONSTRAINT fk_fact_opening_account_daily_staff_id FOREIGN KEY (staff_id) REFERENCES public.dim_staff(staff_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_presale_trial fk_fact_presale_trial_customer; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial
    ADD CONSTRAINT fk_fact_presale_trial_customer FOREIGN KEY (customer_id) REFERENCES public.dim_customer(customer_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_renewal_daily fk_fact_renewal_daily_channel_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_renewal_daily
    ADD CONSTRAINT fk_fact_renewal_daily_channel_id FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_renewal_daily fk_fact_renewal_daily_version_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_renewal_daily
    ADD CONSTRAINT fk_fact_renewal_daily_version_id FOREIGN KEY (version_id) REFERENCES public.dim_product_version(version_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_daily fk_fact_revenue_daily_channel_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_daily
    ADD CONSTRAINT fk_fact_revenue_daily_channel_id FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_daily fk_fact_revenue_daily_department_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_daily
    ADD CONSTRAINT fk_fact_revenue_daily_department_id FOREIGN KEY (department_id) REFERENCES public.dim_department(department_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_daily fk_fact_revenue_daily_staff_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_daily
    ADD CONSTRAINT fk_fact_revenue_daily_staff_id FOREIGN KEY (staff_id) REFERENCES public.dim_staff(staff_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_daily fk_fact_revenue_daily_version_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_daily
    ADD CONSTRAINT fk_fact_revenue_daily_version_id FOREIGN KEY (version_id) REFERENCES public.dim_product_version(version_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_order fk_fact_revenue_order_channel_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_order
    ADD CONSTRAINT fk_fact_revenue_order_channel_id FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_order fk_fact_revenue_order_channel_source_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_order
    ADD CONSTRAINT fk_fact_revenue_order_channel_source_id FOREIGN KEY (channel_source_id) REFERENCES public.dim_channel_source(source_id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: fact_revenue_order fk_fact_revenue_order_customer; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_order
    ADD CONSTRAINT fk_fact_revenue_order_customer FOREIGN KEY (customer_id) REFERENCES public.dim_customer(customer_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_order fk_fact_revenue_order_department_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_order
    ADD CONSTRAINT fk_fact_revenue_order_department_id FOREIGN KEY (department_id) REFERENCES public.dim_department(department_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_order fk_fact_revenue_order_staff_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_order
    ADD CONSTRAINT fk_fact_revenue_order_staff_id FOREIGN KEY (staff_id) REFERENCES public.dim_staff(staff_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_order fk_fact_revenue_order_version_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_order
    ADD CONSTRAINT fk_fact_revenue_order_version_id FOREIGN KEY (version_id) REFERENCES public.dim_product_version(version_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_version_sales_daily fk_fact_version_sales_daily_channel_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_version_sales_daily
    ADD CONSTRAINT fk_fact_version_sales_daily_channel_id FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_version_sales_daily fk_fact_version_sales_daily_version_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_version_sales_daily
    ADD CONSTRAINT fk_fact_version_sales_daily_version_id FOREIGN KEY (version_id) REFERENCES public.dim_product_version(version_id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: fact_presale_trial_assignment fk_presale_assignment_channel; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_assignment
    ADD CONSTRAINT fk_presale_assignment_channel FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: fact_presale_trial_assignment fk_presale_assignment_staff; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_assignment
    ADD CONSTRAINT fk_presale_assignment_staff FOREIGN KEY (staff_id) REFERENCES public.dim_staff(staff_id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: fact_presale_trial_assignment fk_presale_assignment_trial; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_assignment
    ADD CONSTRAINT fk_presale_assignment_trial FOREIGN KEY (trial_id) REFERENCES public.fact_presale_trial(trial_id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: fact_presale_trial_behavior fk_presale_behavior_trial; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_behavior
    ADD CONSTRAINT fk_presale_behavior_trial FOREIGN KEY (trial_id) REFERENCES public.fact_presale_trial(trial_id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: fact_presale_trial_extension fk_presale_extension_trial; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial_extension
    ADD CONSTRAINT fk_presale_extension_trial FOREIGN KEY (trial_id) REFERENCES public.fact_presale_trial(trial_id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: fact_presale_trial fk_presale_trial_channel; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial
    ADD CONSTRAINT fk_presale_trial_channel FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: fact_presale_trial fk_presale_trial_owner; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial
    ADD CONSTRAINT fk_presale_trial_owner FOREIGN KEY (config_owner_id) REFERENCES public.dim_staff(staff_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_presale_trial fk_presale_trial_purchased_version; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial
    ADD CONSTRAINT fk_presale_trial_purchased_version FOREIGN KEY (purchased_version_id) REFERENCES public.dim_product_version(version_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_presale_trial fk_presale_trial_version; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_presale_trial
    ADD CONSTRAINT fk_presale_trial_version FOREIGN KEY (expected_version_id) REFERENCES public.dim_product_version(version_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_channel_monthly fk_revenue_monthly_channel_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_channel_monthly
    ADD CONSTRAINT fk_revenue_monthly_channel_id FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: fact_revenue_monthly_override fk_revenue_override_channel; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_monthly_override
    ADD CONSTRAINT fk_revenue_override_channel FOREIGN KEY (channel_id) REFERENCES public.dim_channel(channel_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_revenue_monthly_override fk_revenue_override_department; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fact_revenue_monthly_override
    ADD CONSTRAINT fk_revenue_override_department FOREIGN KEY (department_id) REFERENCES public.dim_department(department_id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict HcdrUSBMIONpVAfm7N44S1QP0NbwCJ3INeUslxY3hvFl0YuQtmfgvOYE5mqYlTD


--
-- Name: crm_sync_run / crm_object_record / crm_object_schema; Type: TABLE; Schema: public; Owner: -
-- 纷享销客 CRM 落库表，与 scripts/migrations/20260723_crm_fxiaoke_sync.sql 保持一致。
--

CREATE TABLE IF NOT EXISTS public.crm_sync_run (
    run_id bigserial PRIMARY KEY,
    started_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    finished_at timestamp without time zone,
    status text DEFAULT 'running'::text NOT NULL,
    object_count integer DEFAULT 0 NOT NULL,
    record_count integer DEFAULT 0 NOT NULL,
    error_message text,
    actor_user_id bigint,
    total_object_count integer DEFAULT 0 NOT NULL,
    completed_object_count integer DEFAULT 0 NOT NULL,
    failed_object_count integer DEFAULT 0 NOT NULL,
    current_object text,
    result jsonb
);

CREATE INDEX IF NOT EXISTS idx_crm_sync_run_started_at
    ON public.crm_sync_run (started_at DESC);

CREATE TABLE IF NOT EXISTS public.crm_object_record (
    object_api_name text NOT NULL,
    record_id text NOT NULL,
    name text,
    owner_id text,
    owner_name text,
    own_department_id text,
    life_status text,
    is_deleted boolean DEFAULT false NOT NULL,
    crm_created_at timestamp without time zone,
    crm_modified_at timestamp without time zone,
    payload jsonb NOT NULL,
    synced_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    PRIMARY KEY (object_api_name, record_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_object_record_modified
    ON public.crm_object_record (object_api_name, crm_modified_at);

CREATE TABLE IF NOT EXISTS public.crm_object_schema (
    object_api_name text NOT NULL,
    field_api_name text NOT NULL,
    label text,
    field_type text,
    is_custom boolean DEFAULT false NOT NULL,
    options jsonb,
    captured_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    PRIMARY KEY (object_api_name, field_api_name)
);


--
-- Name: dim_user_totp / dim_user_totp_device; Type: TABLE; Schema: public; Owner: -
-- 超级管理员两步验证（TOTP，按设备管理），与 scripts/migrations/20260724_super_admin_totp.sql 保持一致。
--

CREATE TABLE IF NOT EXISTS public.dim_user_totp (
    user_id bigint PRIMARY KEY REFERENCES public.dim_user (user_id) ON DELETE CASCADE,
    is_enabled smallint DEFAULT 0 NOT NULL,
    failed_attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS public.dim_user_totp_device (
    id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES public.dim_user (user_id) ON DELETE CASCADE,
    label character varying(64) NOT NULL,
    secret text NOT NULL,
    confirmed_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    last_used_at timestamp without time zone,
    last_used_step bigint
);

CREATE INDEX IF NOT EXISTS idx_totp_device_user
    ON public.dim_user_totp_device (user_id);

CREATE TABLE IF NOT EXISTS public.auth_login_throttle (
    username character varying(64) PRIMARY KEY,
    failed_attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp without time zone,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: fact_compute_customer_snapshot.customer_id; Type: COLUMN; Schema: public; Owner: -
-- 算力客户快照挂接稳定客户主数据，与 scripts/migrations/20260723_compute_customer_identity.sql 保持一致。
--

ALTER TABLE public.fact_compute_customer_snapshot
    ADD COLUMN IF NOT EXISTS customer_id bigint;

COMMENT ON COLUMN public.fact_compute_customer_snapshot.customer_id IS
    '客户主数据ID；同一客户的多个算力账号共享该ID，无法唯一匹配时保持为空';

CREATE INDEX IF NOT EXISTS idx_compute_snapshot_customer
    ON public.fact_compute_customer_snapshot (customer_id);

ALTER TABLE public.fact_compute_customer_snapshot
    DROP CONSTRAINT IF EXISTS fk_compute_snapshot_customer;

ALTER TABLE public.fact_compute_customer_snapshot
    ADD CONSTRAINT fk_compute_snapshot_customer FOREIGN KEY (customer_id) REFERENCES public.dim_customer(customer_id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: fact_current_customer_snapshot / fact_current_customer_deal / dim_sales_alias; Type: INDEX+FK CONSTRAINT; Schema: public; Owner: -
-- 当前客户每日快照与成交事件，与 scripts/migrations/20260728_current_customer_snapshot.sql 保持一致。
--

CREATE UNIQUE INDEX IF NOT EXISTS uk_current_customer_snapshot_day_account
    ON public.fact_current_customer_snapshot (snapshot_date, account_key);

CREATE INDEX IF NOT EXISTS idx_current_customer_snapshot_level
    ON public.fact_current_customer_snapshot (snapshot_date, level);

CREATE INDEX IF NOT EXISTS idx_current_customer_snapshot_customer
    ON public.fact_current_customer_snapshot (customer_id);

ALTER TABLE public.fact_current_customer_snapshot
    DROP CONSTRAINT IF EXISTS fk_current_customer_snapshot_customer;

ALTER TABLE public.fact_current_customer_snapshot
    ADD CONSTRAINT fk_current_customer_snapshot_customer FOREIGN KEY (customer_id) REFERENCES public.dim_customer(customer_id) ON UPDATE CASCADE ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uk_current_customer_deal_account
    ON public.fact_current_customer_deal (account_key);

CREATE INDEX IF NOT EXISTS idx_current_customer_deal_date
    ON public.fact_current_customer_deal (deal_date);

CREATE UNIQUE INDEX IF NOT EXISTS uk_sales_alias_name
    ON public.dim_sales_alias (alias_name);

ALTER TABLE public.dim_sales_alias
    DROP CONSTRAINT IF EXISTS fk_sales_alias_staff;

ALTER TABLE public.dim_sales_alias
    ADD CONSTRAINT fk_sales_alias_staff FOREIGN KEY (staff_id) REFERENCES public.dim_staff(staff_id) ON UPDATE CASCADE ON DELETE SET NULL;
