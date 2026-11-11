--
-- PostgreSQL database dump
--

-- Dumped from database version 15.13
-- Dumped by pg_dump version 15.13

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: cleanup_expired_api_cache(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE OR REPLACE FUNCTION public.cleanup_expired_api_cache() RETURNS integer
    LANGUAGE plpgsql
    AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM api_response_cache WHERE expires_at < CURRENT_TIMESTAMP;
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$;


--
-- Name: update_api_response_cache_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE OR REPLACE FUNCTION public.update_api_response_cache_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;


--
-- Name: update_tv_show_cache_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE OR REPLACE FUNCTION public.update_tv_show_cache_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;


--
-- Name: update_tv_show_requests_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE OR REPLACE FUNCTION public.update_tv_show_requests_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.requests (
    id integer NOT NULL,
    user_id integer,
    tmdb_id integer NOT NULL,
    title character varying(500) NOT NULL,
    year integer,
    poster_path character varying(500),
    overview text,
    status character varying(50) DEFAULT 'pending'::character varying,
    requested_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    notes text,
    content_rating character varying(10),
    imdb_id character varying(20),
    rotten_tomatoes_critics integer,
    rotten_tomatoes_audience integer,
    popularity numeric(10,3),
    putio_transfer_id integer,
    putio_transfer_status character varying(50),
    putio_transfer_progress numeric(5,2) DEFAULT 0.00,
    putio_transfer_speed bigint DEFAULT 0,
    putio_transfer_eta integer,
    putio_transfer_added_at timestamp without time zone,
    putio_transfer_completed_at timestamp without time zone,
    notification_sent boolean DEFAULT false,
    notification_sent_at timestamp without time zone,
    archived_at timestamp without time zone,
    requestor_email character varying(255),
    plex_movie_key text,
    plex_detected_at timestamp without time zone,
    release_date date,
    vote_average numeric(3,1) DEFAULT 0,
    genre_ids json DEFAULT '[]'::json,
    torrent_count integer DEFAULT 0,
    torrent_best_quality character varying(10),
    torrent_best_seeders integer DEFAULT 0,
    torrent_health_score integer DEFAULT 0,
    torrent_last_checked timestamp without time zone,
    plex_last_checked timestamp with time zone,
    plex_available boolean,
    plex_library_key character varying(255),
    rejection_reason text
);


--
-- Name: active_requests; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.active_requests AS
 SELECT requests.id,
    requests.user_id,
    requests.tmdb_id,
    requests.title,
    requests.year,
    requests.poster_path,
    requests.overview,
    requests.status,
    requests.requested_at,
    requests.notes,
    requests.content_rating,
    requests.imdb_id,
    requests.rotten_tomatoes_critics,
    requests.rotten_tomatoes_audience,
    requests.popularity,
    requests.putio_transfer_id,
    requests.putio_transfer_status,
    requests.putio_transfer_progress,
    requests.putio_transfer_speed,
    requests.putio_transfer_eta,
    requests.putio_transfer_added_at,
    requests.putio_transfer_completed_at,
    requests.notification_sent,
    requests.notification_sent_at,
    requests.archived_at,
    requests.requestor_email
   FROM public.requests
  WHERE (requests.archived_at IS NULL);


--
-- Name: api_response_cache; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_response_cache (
    id integer NOT NULL,
    cache_key character varying(255) NOT NULL,
    cache_type character varying(50) NOT NULL,
    response_data jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    expires_at timestamp with time zone NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb,
    version integer DEFAULT 1
);


--
-- Name: api_response_cache_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.api_response_cache_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: api_response_cache_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.api_response_cache_id_seq OWNED BY public.api_response_cache.id;


--
-- Name: blocked_movies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.blocked_movies (
    id integer NOT NULL,
    tmdb_id integer NOT NULL,
    title character varying(500) NOT NULL,
    year integer,
    poster_path character varying(500),
    reason character varying(1000),
    blocked_by character varying(255) NOT NULL,
    blocked_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: TABLE blocked_movies; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.blocked_movies IS 'Movies that have been blocked by administrators from appearing in search results';


--
-- Name: COLUMN blocked_movies.tmdb_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.blocked_movies.tmdb_id IS 'The Movie Database ID of the blocked movie';


--
-- Name: COLUMN blocked_movies.title; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.blocked_movies.title IS 'Title of the blocked movie';


--
-- Name: COLUMN blocked_movies.year; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.blocked_movies.year IS 'Release year of the blocked movie';


--
-- Name: COLUMN blocked_movies.poster_path; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.blocked_movies.poster_path IS 'TMDB poster path for the blocked movie';


--
-- Name: COLUMN blocked_movies.reason; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.blocked_movies.reason IS 'Optional reason for blocking the movie';


--
-- Name: COLUMN blocked_movies.blocked_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.blocked_movies.blocked_by IS 'Username of the admin who blocked the movie';


--
-- Name: COLUMN blocked_movies.blocked_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.blocked_movies.blocked_at IS 'Timestamp when the movie was blocked';


--
-- Name: blocked_movies_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.blocked_movies_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: blocked_movies_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.blocked_movies_id_seq OWNED BY public.blocked_movies.id;


--
-- Name: curated_lists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.curated_lists (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    description text,
    category character varying(100) NOT NULL,
    trakt_list_id character varying(100),
    trakt_slug character varying(255),
    last_synced timestamp with time zone,
    is_active boolean DEFAULT true,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    source_type character varying(20) DEFAULT 'trakt'::character varying,
    tmdb_list_id integer,
    CONSTRAINT curated_lists_source_type_check CHECK (((source_type)::text = ANY ((ARRAY['trakt'::character varying, 'tmdb'::character varying])::text[])))
);


--
-- Name: curated_lists_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.curated_lists_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: curated_lists_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.curated_lists_id_seq OWNED BY public.curated_lists.id;


--
-- Name: email_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_queue (
    id integer NOT NULL,
    to_email character varying(255) NOT NULL,
    to_name character varying(255),
    subject character varying(255) NOT NULL,
    body_text text,
    body_html text,
    request_id integer,
    status character varying(50) DEFAULT 'pending'::character varying,
    attempts integer DEFAULT 0,
    last_attempt_at timestamp without time zone,
    error_message text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    sent_at timestamp without time zone
);


--
-- Name: email_queue_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.email_queue_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: email_queue_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.email_queue_id_seq OWNED BY public.email_queue.id;


--
-- Name: list_movies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.list_movies (
    id integer NOT NULL,
    list_id integer NOT NULL,
    tmdb_id integer NOT NULL,
    trakt_id integer,
    "position" integer DEFAULT 0,
    added_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: list_movies_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.list_movies_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: list_movies_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.list_movies_id_seq OWNED BY public.list_movies.id;


--
-- Name: plex_movies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plex_movies (
    id integer NOT NULL,
    plex_rating_key character varying(50) NOT NULL,
    plex_library_key character varying(50) NOT NULL,
    title character varying(500) NOT NULL,
    year integer,
    tmdb_id integer,
    imdb_id character varying(20),
    duration bigint,
    added_at timestamp without time zone,
    updated_at timestamp without time zone,
    view_count integer DEFAULT 0,
    last_viewed_at timestamp without time zone,
    summary text,
    tagline text,
    poster_url text,
    thumb_url text,
    art_url text,
    content_rating character varying(10),
    studio character varying(200),
    synced_at timestamp without time zone DEFAULT now(),
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT now(),
    guid text
);


--
-- Name: movie_requests_with_plex; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.movie_requests_with_plex AS
 SELECT r.id AS request_id,
    r.tmdb_id,
    r.title AS request_title,
    r.year AS request_year,
    r.status,
    r.plex_available,
    r.plex_movie_key,
    pm.plex_rating_key,
    pm.title AS plex_title,
    pm.year AS plex_year,
    pm.duration,
    pm.added_at AS plex_added_at,
    pm.view_count AS plex_view_count,
    pm.last_viewed_at AS plex_last_viewed_at,
    pm.synced_at AS plex_synced_at
   FROM (public.requests r
     LEFT JOIN public.plex_movies pm ON (((r.plex_movie_key = (pm.plex_rating_key)::text) OR ((r.tmdb_id = pm.tmdb_id) AND (r.tmdb_id IS NOT NULL)) OR ((lower((r.title)::text) = lower((pm.title)::text)) AND (r.year = pm.year)))))
  WHERE ((pm.is_active = true) OR (pm.is_active IS NULL));


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id integer NOT NULL,
    user_id integer,
    request_id integer,
    type character varying(50) NOT NULL,
    title character varying(255) NOT NULL,
    message text NOT NULL,
    read boolean DEFAULT false,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    read_at timestamp without time zone
);


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notifications_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notifications_id_seq OWNED BY public.notifications.id;


--
-- Name: plex_availability; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plex_availability (
    id integer NOT NULL,
    tmdb_id integer NOT NULL,
    title character varying(500),
    year integer,
    is_available boolean DEFAULT false NOT NULL,
    notes text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: plex_availability_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.plex_availability_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: plex_availability_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.plex_availability_id_seq OWNED BY public.plex_availability.id;


--
-- Name: plex_availability_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plex_availability_logs (
    id integer NOT NULL,
    request_id integer NOT NULL,
    previous_status character varying(50),
    new_status character varying(50),
    plex_available_before boolean,
    plex_available_after boolean,
    library_key character varying(255),
    checked_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    error_message text
);


--
-- Name: plex_availability_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.plex_availability_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: plex_availability_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.plex_availability_logs_id_seq OWNED BY public.plex_availability_logs.id;


--
-- Name: plex_movies_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.plex_movies_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: plex_movies_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.plex_movies_id_seq OWNED BY public.plex_movies.id;


--
-- Name: plex_tv_episodes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plex_tv_episodes (
    id integer NOT NULL,
    plex_rating_key character varying(50) NOT NULL,
    show_rating_key character varying(50) NOT NULL,
    season_number integer NOT NULL,
    episode_number integer NOT NULL,
    title character varying(500),
    duration bigint,
    added_at timestamp without time zone,
    updated_at timestamp without time zone,
    view_count integer DEFAULT 0,
    last_viewed_at timestamp without time zone,
    summary text,
    thumb_url text,
    synced_at timestamp without time zone DEFAULT now(),
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT now()
);


--
-- Name: plex_tv_episodes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.plex_tv_episodes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: plex_tv_episodes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.plex_tv_episodes_id_seq OWNED BY public.plex_tv_episodes.id;


--
-- Name: plex_tv_shows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plex_tv_shows (
    id integer NOT NULL,
    plex_rating_key character varying(50) NOT NULL,
    plex_library_key character varying(50) NOT NULL,
    title character varying(500) NOT NULL,
    year integer,
    tmdb_id integer,
    imdb_id character varying(20),
    added_at timestamp without time zone,
    updated_at timestamp without time zone,
    summary text,
    poster_url text,
    thumb_url text,
    art_url text,
    content_rating character varying(10),
    studio character varying(200),
    season_count integer DEFAULT 0,
    episode_count integer DEFAULT 0,
    synced_at timestamp without time zone DEFAULT now(),
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT now(),
    guid text
);


--
-- Name: plex_tv_shows_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.plex_tv_shows_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: plex_tv_shows_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.plex_tv_shows_id_seq OWNED BY public.plex_tv_shows.id;


--
-- Name: push_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_subscriptions (
    id integer NOT NULL,
    endpoint text NOT NULL,
    p256dh_key text NOT NULL,
    auth_key text NOT NULL,
    user_agent text,
    user_id text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    user_id_int integer,
    username text
);


--
-- Name: push_subscriptions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.push_subscriptions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: push_subscriptions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.push_subscriptions_id_seq OWNED BY public.push_subscriptions.id;


--
-- Name: refresh_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refresh_tokens (
    id integer NOT NULL,
    user_id integer NOT NULL,
    token_hash character varying(64) NOT NULL,
    device_id character varying(64) NOT NULL,
    device_name character varying(255),
    user_agent text,
    ip_address inet,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    last_used_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at timestamp without time zone NOT NULL,
    revoked boolean DEFAULT false NOT NULL,
    revoked_at timestamp without time zone,
    revoked_reason character varying(255)
);


--
-- Name: refresh_tokens_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.refresh_tokens_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: refresh_tokens_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.refresh_tokens_id_seq OWNED BY public.refresh_tokens.id;


--
-- Name: requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.requests_id_seq OWNED BY public.requests.id;


--
-- Name: settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.settings (
    id integer NOT NULL,
    key character varying(255) NOT NULL,
    value text,
    description text,
    category character varying(100) DEFAULT 'general'::character varying,
    is_sensitive boolean DEFAULT false,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: settings_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.settings_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: settings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.settings_id_seq OWNED BY public.settings.id;


--
-- Name: torrent_availability_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.torrent_availability_logs (
    id integer NOT NULL,
    request_id integer,
    checked_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    torrent_count integer,
    best_quality character varying(10),
    best_seeders integer,
    health_score integer,
    error_message text
);


--
-- Name: torrent_availability_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.torrent_availability_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: torrent_availability_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.torrent_availability_logs_id_seq OWNED BY public.torrent_availability_logs.id;


--
-- Name: tv_show_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tv_show_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tmdb_id integer NOT NULL,
    show_title character varying(255) NOT NULL,
    show_overview text,
    poster_path character varying(255),
    backdrop_path character varying(255),
    first_air_date date,
    vote_average numeric(3,1),
    genre_ids integer[],
    number_of_seasons integer,
    number_of_episodes integer,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    imdb_id character varying(20),
    content_rating character varying(10),
    requested_seasons integer[] DEFAULT ARRAY[]::integer[],
    requested_episodes jsonb DEFAULT '{}'::jsonb,
    requested_by character varying(255) NOT NULL,
    requestor_email character varying(255),
    requested_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    notes text,
    approved_at timestamp with time zone,
    rejected_at timestamp with time zone,
    available_at timestamp with time zone,
    archived_at timestamp with time zone,
    is_available_on_plex boolean DEFAULT false,
    is_manual_override boolean DEFAULT false,
    plex_library_name character varying(255),
    putio_transfer_id integer,
    putio_transfer_status character varying(50),
    putio_transfer_progress integer DEFAULT 0,
    putio_transfer_speed bigint,
    putio_transfer_eta integer,
    putio_transfer_added_at timestamp with time zone,
    putio_transfer_completed_at timestamp with time zone,
    notification_sent boolean DEFAULT false,
    notification_sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: tv_requests_with_plex; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.tv_requests_with_plex AS
 SELECT tr.id AS request_id,
    tr.tmdb_id,
    tr.show_title AS request_title,
    tr.first_air_date,
    tr.status,
    tr.is_available_on_plex,
    pts.plex_rating_key,
    pts.title AS plex_title,
    pts.year AS plex_year,
    pts.season_count,
    pts.episode_count,
    pts.synced_at AS plex_synced_at
   FROM (public.tv_show_requests tr
     LEFT JOIN public.plex_tv_shows pts ON ((((tr.tmdb_id = pts.tmdb_id) AND (tr.tmdb_id IS NOT NULL)) OR ((lower((tr.show_title)::text) = lower((pts.title)::text)) AND (EXTRACT(year FROM tr.first_air_date) = (pts.year)::numeric)))))
  WHERE ((pts.is_active = true) OR (pts.is_active IS NULL));


--
-- Name: tv_show_cache; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tv_show_cache (
    id integer NOT NULL,
    tmdb_id integer NOT NULL,
    name character varying(500) NOT NULL,
    first_air_date date,
    imdb_id character varying(20),
    content_rating character varying(10),
    backdrop_path character varying(200),
    is_available_on_plex boolean DEFAULT false NOT NULL,
    is_manual_override boolean DEFAULT false NOT NULL,
    plex_availability_data jsonb,
    enriched_data jsonb NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    expires_at timestamp without time zone NOT NULL
);


--
-- Name: tv_show_cache_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.tv_show_cache_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: tv_show_cache_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.tv_show_cache_id_seq OWNED BY public.tv_show_cache.id;


--
-- Name: user_audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id integer,
    username character varying(255),
    event_type character varying(50) NOT NULL,
    event_category character varying(50) NOT NULL,
    event_data jsonb,
    ip_address inet,
    user_agent text,
    session_id character varying(255),
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: user_notification_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_notification_preferences (
    id integer NOT NULL,
    user_id integer NOT NULL,
    username text NOT NULL,
    notify_on_my_requests boolean DEFAULT true,
    notify_on_movie_available boolean DEFAULT true,
    notify_on_new_requests boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    notify_on_torrent_available boolean DEFAULT true,
    email_on_my_requests boolean DEFAULT true,
    email_on_movie_available boolean DEFAULT true,
    email_on_new_requests boolean DEFAULT false,
    email_on_torrent_available boolean DEFAULT true
);


--
-- Name: user_notification_preferences_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_notification_preferences_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_notification_preferences_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_notification_preferences_id_seq OWNED BY public.user_notification_preferences.id;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    username character varying(255) NOT NULL,
    email character varying(255) NOT NULL,
    display_name character varying(255),
    plex_user_id character varying(255),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    plex_id character varying(255),
    plex_uuid character varying(255),
    title character varying(255),
    thumb text,
    plex_token text,
    is_admin boolean DEFAULT false,
    last_login timestamp without time zone
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: api_response_cache id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_response_cache ALTER COLUMN id SET DEFAULT nextval('public.api_response_cache_id_seq'::regclass);


--
-- Name: blocked_movies id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocked_movies ALTER COLUMN id SET DEFAULT nextval('public.blocked_movies_id_seq'::regclass);


--
-- Name: curated_lists id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curated_lists ALTER COLUMN id SET DEFAULT nextval('public.curated_lists_id_seq'::regclass);


--
-- Name: email_queue id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_queue ALTER COLUMN id SET DEFAULT nextval('public.email_queue_id_seq'::regclass);


--
-- Name: list_movies id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.list_movies ALTER COLUMN id SET DEFAULT nextval('public.list_movies_id_seq'::regclass);


--
-- Name: notifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications ALTER COLUMN id SET DEFAULT nextval('public.notifications_id_seq'::regclass);


--
-- Name: plex_availability id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_availability ALTER COLUMN id SET DEFAULT nextval('public.plex_availability_id_seq'::regclass);


--
-- Name: plex_availability_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_availability_logs ALTER COLUMN id SET DEFAULT nextval('public.plex_availability_logs_id_seq'::regclass);


--
-- Name: plex_movies id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_movies ALTER COLUMN id SET DEFAULT nextval('public.plex_movies_id_seq'::regclass);


--
-- Name: plex_tv_episodes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_tv_episodes ALTER COLUMN id SET DEFAULT nextval('public.plex_tv_episodes_id_seq'::regclass);


--
-- Name: plex_tv_shows id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_tv_shows ALTER COLUMN id SET DEFAULT nextval('public.plex_tv_shows_id_seq'::regclass);


--
-- Name: push_subscriptions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions ALTER COLUMN id SET DEFAULT nextval('public.push_subscriptions_id_seq'::regclass);


--
-- Name: refresh_tokens id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens ALTER COLUMN id SET DEFAULT nextval('public.refresh_tokens_id_seq'::regclass);


--
-- Name: requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requests ALTER COLUMN id SET DEFAULT nextval('public.requests_id_seq'::regclass);


--
-- Name: settings id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settings ALTER COLUMN id SET DEFAULT nextval('public.settings_id_seq'::regclass);


--
-- Name: torrent_availability_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.torrent_availability_logs ALTER COLUMN id SET DEFAULT nextval('public.torrent_availability_logs_id_seq'::regclass);


--
-- Name: tv_show_cache id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tv_show_cache ALTER COLUMN id SET DEFAULT nextval('public.tv_show_cache_id_seq'::regclass);


--
-- Name: user_notification_preferences id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_notification_preferences ALTER COLUMN id SET DEFAULT nextval('public.user_notification_preferences_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: api_response_cache api_response_cache_cache_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_response_cache
    ADD CONSTRAINT api_response_cache_cache_key_key UNIQUE (cache_key);


--
-- Name: api_response_cache api_response_cache_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_response_cache
    ADD CONSTRAINT api_response_cache_pkey PRIMARY KEY (id);


--
-- Name: blocked_movies blocked_movies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocked_movies
    ADD CONSTRAINT blocked_movies_pkey PRIMARY KEY (id);


--
-- Name: blocked_movies blocked_movies_tmdb_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocked_movies
    ADD CONSTRAINT blocked_movies_tmdb_id_key UNIQUE (tmdb_id);


--
-- Name: curated_lists curated_lists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curated_lists
    ADD CONSTRAINT curated_lists_pkey PRIMARY KEY (id);


--
-- Name: email_queue email_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_queue
    ADD CONSTRAINT email_queue_pkey PRIMARY KEY (id);


--
-- Name: list_movies list_movies_list_id_tmdb_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.list_movies
    ADD CONSTRAINT list_movies_list_id_tmdb_id_key UNIQUE (list_id, tmdb_id);


--
-- Name: list_movies list_movies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.list_movies
    ADD CONSTRAINT list_movies_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: plex_availability_logs plex_availability_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_availability_logs
    ADD CONSTRAINT plex_availability_logs_pkey PRIMARY KEY (id);


--
-- Name: plex_availability plex_availability_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_availability
    ADD CONSTRAINT plex_availability_pkey PRIMARY KEY (id);


--
-- Name: plex_availability plex_availability_tmdb_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_availability
    ADD CONSTRAINT plex_availability_tmdb_id_key UNIQUE (tmdb_id);


--
-- Name: plex_movies plex_movies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_movies
    ADD CONSTRAINT plex_movies_pkey PRIMARY KEY (id);


--
-- Name: plex_movies plex_movies_plex_rating_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_movies
    ADD CONSTRAINT plex_movies_plex_rating_key_key UNIQUE (plex_rating_key);


--
-- Name: plex_tv_episodes plex_tv_episodes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_tv_episodes
    ADD CONSTRAINT plex_tv_episodes_pkey PRIMARY KEY (id);


--
-- Name: plex_tv_episodes plex_tv_episodes_plex_rating_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_tv_episodes
    ADD CONSTRAINT plex_tv_episodes_plex_rating_key_key UNIQUE (plex_rating_key);


--
-- Name: plex_tv_shows plex_tv_shows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_tv_shows
    ADD CONSTRAINT plex_tv_shows_pkey PRIMARY KEY (id);


--
-- Name: plex_tv_shows plex_tv_shows_plex_rating_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_tv_shows
    ADD CONSTRAINT plex_tv_shows_plex_rating_key_key UNIQUE (plex_rating_key);


--
-- Name: push_subscriptions push_subscriptions_endpoint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint);


--
-- Name: push_subscriptions push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: refresh_tokens refresh_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_pkey PRIMARY KEY (id);


--
-- Name: requests requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requests
    ADD CONSTRAINT requests_pkey PRIMARY KEY (id);


--
-- Name: settings settings_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_key_key UNIQUE (key);


--
-- Name: settings settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (id);


--
-- Name: torrent_availability_logs torrent_availability_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.torrent_availability_logs
    ADD CONSTRAINT torrent_availability_logs_pkey PRIMARY KEY (id);


--
-- Name: tv_show_cache tv_show_cache_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tv_show_cache
    ADD CONSTRAINT tv_show_cache_pkey PRIMARY KEY (id);


--
-- Name: tv_show_cache tv_show_cache_tmdb_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tv_show_cache
    ADD CONSTRAINT tv_show_cache_tmdb_id_key UNIQUE (tmdb_id);


--
-- Name: tv_show_requests tv_show_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tv_show_requests
    ADD CONSTRAINT tv_show_requests_pkey PRIMARY KEY (id);


--
-- Name: user_audit_logs user_audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_audit_logs
    ADD CONSTRAINT user_audit_logs_pkey PRIMARY KEY (id);


--
-- Name: user_notification_preferences user_notification_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_notification_preferences
    ADD CONSTRAINT user_notification_preferences_pkey PRIMARY KEY (id);


--
-- Name: user_notification_preferences user_notification_preferences_user_id_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_notification_preferences
    ADD CONSTRAINT user_notification_preferences_user_id_username_key UNIQUE (user_id, username);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: curated_lists_tmdb_list_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX curated_lists_tmdb_list_id_idx ON public.curated_lists USING btree (tmdb_list_id) WHERE (tmdb_list_id IS NOT NULL);


--
-- Name: curated_lists_trakt_list_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX curated_lists_trakt_list_id_idx ON public.curated_lists USING btree (trakt_list_id) WHERE (trakt_list_id IS NOT NULL);


--
-- Name: curated_lists_trakt_slug_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX curated_lists_trakt_slug_idx ON public.curated_lists USING btree (trakt_slug) WHERE (trakt_slug IS NOT NULL);


--
-- Name: idx_api_response_cache_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_api_response_cache_expires_at ON public.api_response_cache USING btree (expires_at);


--
-- Name: idx_api_response_cache_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_api_response_cache_key ON public.api_response_cache USING btree (cache_key);


--
-- Name: idx_api_response_cache_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_api_response_cache_type ON public.api_response_cache USING btree (cache_type);


--
-- Name: idx_api_response_cache_type_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_api_response_cache_type_expires ON public.api_response_cache USING btree (cache_type, expires_at);


--
-- Name: idx_blocked_movies_blocked_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_blocked_movies_blocked_at ON public.blocked_movies USING btree (blocked_at);


--
-- Name: idx_blocked_movies_blocked_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_blocked_movies_blocked_by ON public.blocked_movies USING btree (blocked_by);


--
-- Name: idx_blocked_movies_tmdb_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_blocked_movies_tmdb_id ON public.blocked_movies USING btree (tmdb_id);


--
-- Name: idx_email_queue_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_queue_created_at ON public.email_queue USING btree (created_at);


--
-- Name: idx_email_queue_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_queue_status ON public.email_queue USING btree (status);


--
-- Name: idx_email_queue_to_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_queue_to_email ON public.email_queue USING btree (to_email);


--
-- Name: idx_notifications_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_created_at ON public.notifications USING btree (created_at);


--
-- Name: idx_notifications_read; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_read ON public.notifications USING btree (read);


--
-- Name: idx_notifications_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_type ON public.notifications USING btree (type);


--
-- Name: idx_notifications_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_user_id ON public.notifications USING btree (user_id);


--
-- Name: idx_plex_availability_logs_checked_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_availability_logs_checked_at ON public.plex_availability_logs USING btree (checked_at);


--
-- Name: idx_plex_availability_logs_request_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_availability_logs_request_id ON public.plex_availability_logs USING btree (request_id);


--
-- Name: idx_plex_availability_tmdb_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_availability_tmdb_id ON public.plex_availability USING btree (tmdb_id);


--
-- Name: idx_plex_movies_guid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_movies_guid ON public.plex_movies USING btree (guid);


--
-- Name: idx_plex_movies_is_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_movies_is_active ON public.plex_movies USING btree (is_active);


--
-- Name: idx_plex_movies_library_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_movies_library_key ON public.plex_movies USING btree (plex_library_key);


--
-- Name: idx_plex_movies_rating_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_movies_rating_key ON public.plex_movies USING btree (plex_rating_key);


--
-- Name: idx_plex_movies_synced_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_movies_synced_at ON public.plex_movies USING btree (synced_at);


--
-- Name: idx_plex_movies_title_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_movies_title_year ON public.plex_movies USING btree (title, year);


--
-- Name: idx_plex_movies_tmdb_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_movies_tmdb_id ON public.plex_movies USING btree (tmdb_id);


--
-- Name: idx_plex_tv_episodes_is_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_tv_episodes_is_active ON public.plex_tv_episodes USING btree (is_active);


--
-- Name: idx_plex_tv_episodes_rating_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_tv_episodes_rating_key ON public.plex_tv_episodes USING btree (plex_rating_key);


--
-- Name: idx_plex_tv_episodes_season_episode; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_tv_episodes_season_episode ON public.plex_tv_episodes USING btree (show_rating_key, season_number, episode_number);


--
-- Name: idx_plex_tv_episodes_show_rating_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_tv_episodes_show_rating_key ON public.plex_tv_episodes USING btree (show_rating_key);


--
-- Name: idx_plex_tv_shows_guid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_tv_shows_guid ON public.plex_tv_shows USING btree (guid);


--
-- Name: idx_plex_tv_shows_is_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_tv_shows_is_active ON public.plex_tv_shows USING btree (is_active);


--
-- Name: idx_plex_tv_shows_library_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_tv_shows_library_key ON public.plex_tv_shows USING btree (plex_library_key);


--
-- Name: idx_plex_tv_shows_rating_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_tv_shows_rating_key ON public.plex_tv_shows USING btree (plex_rating_key);


--
-- Name: idx_plex_tv_shows_title_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_tv_shows_title_year ON public.plex_tv_shows USING btree (title, year);


--
-- Name: idx_plex_tv_shows_tmdb_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plex_tv_shows_tmdb_id ON public.plex_tv_shows USING btree (tmdb_id);


--
-- Name: idx_push_subscriptions_endpoint; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_subscriptions_endpoint ON public.push_subscriptions USING btree (endpoint);


--
-- Name: idx_push_subscriptions_updated_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_subscriptions_updated_at ON public.push_subscriptions USING btree (updated_at);


--
-- Name: idx_push_subscriptions_user_id_int; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_subscriptions_user_id_int ON public.push_subscriptions USING btree (user_id_int);


--
-- Name: idx_push_subscriptions_username; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_subscriptions_username ON public.push_subscriptions USING btree (username);


--
-- Name: idx_refresh_tokens_device_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_refresh_tokens_device_id ON public.refresh_tokens USING btree (device_id);


--
-- Name: idx_refresh_tokens_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_refresh_tokens_expires_at ON public.refresh_tokens USING btree (expires_at);


--
-- Name: idx_refresh_tokens_last_used_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_refresh_tokens_last_used_at ON public.refresh_tokens USING btree (last_used_at);


--
-- Name: idx_refresh_tokens_revoked; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_refresh_tokens_revoked ON public.refresh_tokens USING btree (revoked);


--
-- Name: idx_refresh_tokens_token_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_refresh_tokens_token_hash ON public.refresh_tokens USING btree (token_hash);


--
-- Name: idx_refresh_tokens_unique_device; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_refresh_tokens_unique_device ON public.refresh_tokens USING btree (user_id, device_id) WHERE (revoked = false);


--
-- Name: idx_refresh_tokens_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_refresh_tokens_user_id ON public.refresh_tokens USING btree (user_id);


--
-- Name: idx_requests_archived_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_archived_at ON public.requests USING btree (archived_at);


--
-- Name: idx_requests_availability_check; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_availability_check ON public.requests USING btree (status, torrent_last_checked) WHERE ((status)::text = ANY ((ARRAY['wanted'::character varying, 'pending'::character varying])::text[]));


--
-- Name: idx_requests_imdb_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_imdb_id ON public.requests USING btree (imdb_id);


--
-- Name: idx_requests_notification_sent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_notification_sent ON public.requests USING btree (notification_sent);


--
-- Name: idx_requests_plex_available; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_plex_available ON public.requests USING btree (plex_available);


--
-- Name: idx_requests_plex_last_checked; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_plex_last_checked ON public.requests USING btree (plex_last_checked);


--
-- Name: idx_requests_plex_movie_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_plex_movie_key ON public.requests USING btree (plex_movie_key) WHERE (plex_movie_key IS NOT NULL);


--
-- Name: idx_requests_putio_transfer_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_putio_transfer_id ON public.requests USING btree (putio_transfer_id);


--
-- Name: idx_requests_putio_transfer_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_putio_transfer_status ON public.requests USING btree (putio_transfer_status);


--
-- Name: idx_requests_rejection_reason; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_rejection_reason ON public.requests USING btree (status, rejection_reason);


--
-- Name: idx_requests_requestor_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_requestor_email ON public.requests USING btree (requestor_email);


--
-- Name: idx_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_status ON public.requests USING btree (status);


--
-- Name: idx_requests_status_acquiring; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_status_acquiring ON public.requests USING btree (status) WHERE ((status)::text = 'acquiring'::text);


--
-- Name: idx_requests_status_plex_last_checked; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_status_plex_last_checked ON public.requests USING btree (status, plex_last_checked);


--
-- Name: idx_requests_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_user_id ON public.requests USING btree (user_id);


--
-- Name: idx_requests_vote_average; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_requests_vote_average ON public.requests USING btree (vote_average);


--
-- Name: idx_settings_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_settings_category ON public.settings USING btree (category);


--
-- Name: idx_settings_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_settings_key ON public.settings USING btree (key);


--
-- Name: idx_torrent_availability_logs_checked_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_torrent_availability_logs_checked_at ON public.torrent_availability_logs USING btree (checked_at);


--
-- Name: idx_tv_show_cache_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tv_show_cache_expires_at ON public.tv_show_cache USING btree (expires_at);


--
-- Name: idx_tv_show_cache_is_available; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tv_show_cache_is_available ON public.tv_show_cache USING btree (is_available_on_plex);


--
-- Name: idx_tv_show_cache_tmdb_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tv_show_cache_tmdb_id ON public.tv_show_cache USING btree (tmdb_id);


--
-- Name: idx_tv_show_requests_is_available_on_plex; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tv_show_requests_is_available_on_plex ON public.tv_show_requests USING btree (is_available_on_plex);


--
-- Name: idx_tv_show_requests_requested_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tv_show_requests_requested_at ON public.tv_show_requests USING btree (requested_at);


--
-- Name: idx_tv_show_requests_requested_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tv_show_requests_requested_by ON public.tv_show_requests USING btree (requested_by);


--
-- Name: idx_tv_show_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tv_show_requests_status ON public.tv_show_requests USING btree (status);


--
-- Name: idx_tv_show_requests_tmdb_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tv_show_requests_tmdb_id ON public.tv_show_requests USING btree (tmdb_id);


--
-- Name: idx_user_audit_logs_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_audit_logs_created_at ON public.user_audit_logs USING btree (created_at);


--
-- Name: idx_user_audit_logs_event_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_audit_logs_event_category ON public.user_audit_logs USING btree (event_category);


--
-- Name: idx_user_audit_logs_event_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_audit_logs_event_type ON public.user_audit_logs USING btree (event_type);


--
-- Name: idx_user_audit_logs_ip_address; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_audit_logs_ip_address ON public.user_audit_logs USING btree (ip_address);


--
-- Name: idx_user_audit_logs_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_audit_logs_user_id ON public.user_audit_logs USING btree (user_id);


--
-- Name: idx_user_audit_logs_user_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_audit_logs_user_time ON public.user_audit_logs USING btree (user_id, created_at DESC);


--
-- Name: idx_user_audit_logs_username; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_audit_logs_username ON public.user_audit_logs USING btree (username);


--
-- Name: idx_user_notification_preferences_torrent_available; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_notification_preferences_torrent_available ON public.user_notification_preferences USING btree (notify_on_torrent_available);


--
-- Name: idx_user_notification_preferences_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_notification_preferences_user_id ON public.user_notification_preferences USING btree (user_id);


--
-- Name: idx_user_notification_preferences_username; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_notification_preferences_username ON public.user_notification_preferences USING btree (username);


--
-- Name: idx_users_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_email ON public.users USING btree (email);


--
-- Name: idx_users_username; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_username ON public.users USING btree (username);


--
-- Name: list_movies_list_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX list_movies_list_id_idx ON public.list_movies USING btree (list_id);


--
-- Name: list_movies_position_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX list_movies_position_idx ON public.list_movies USING btree (list_id, "position");


--
-- Name: list_movies_tmdb_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX list_movies_tmdb_id_idx ON public.list_movies USING btree (tmdb_id);


--
-- Name: api_response_cache update_api_response_cache_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_api_response_cache_updated_at BEFORE UPDATE ON public.api_response_cache FOR EACH ROW EXECUTE FUNCTION public.update_api_response_cache_updated_at();


--
-- Name: tv_show_cache update_tv_show_cache_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_tv_show_cache_updated_at BEFORE UPDATE ON public.tv_show_cache FOR EACH ROW EXECUTE FUNCTION public.update_tv_show_cache_updated_at();


--
-- Name: tv_show_requests update_tv_show_requests_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_tv_show_requests_updated_at BEFORE UPDATE ON public.tv_show_requests FOR EACH ROW EXECUTE FUNCTION public.update_tv_show_requests_updated_at();


--
-- Name: email_queue email_queue_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_queue
    ADD CONSTRAINT email_queue_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.requests(id) ON DELETE SET NULL;


--
-- Name: plex_tv_episodes fk_show_rating_key; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_tv_episodes
    ADD CONSTRAINT fk_show_rating_key FOREIGN KEY (show_rating_key) REFERENCES public.plex_tv_shows(plex_rating_key) ON DELETE CASCADE;


--
-- Name: list_movies list_movies_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.list_movies
    ADD CONSTRAINT list_movies_list_id_fkey FOREIGN KEY (list_id) REFERENCES public.curated_lists(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.requests(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: plex_availability_logs plex_availability_logs_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plex_availability_logs
    ADD CONSTRAINT plex_availability_logs_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.requests(id) ON DELETE CASCADE;


--
-- Name: refresh_tokens refresh_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: requests requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requests
    ADD CONSTRAINT requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: torrent_availability_logs torrent_availability_logs_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.torrent_availability_logs
    ADD CONSTRAINT torrent_availability_logs_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.requests(id) ON DELETE CASCADE;


--
-- Name: user_audit_logs user_audit_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_audit_logs
    ADD CONSTRAINT user_audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

