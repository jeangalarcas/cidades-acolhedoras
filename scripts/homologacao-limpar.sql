-- SGA — a cópia de homologação não fala com ninguém de fora e não leva as pessoas (F011; docs/HOMOLOGACAO.md). Roda em scripts/homologacao.sh, depois de copiar o backup.
-- APAGA dados: só num banco de homologação, por isso confere a marca que o script põe.
do $$
declare t text;
begin
  if coalesce(current_setting('sga.homologacao', true), '') <> 'sim' then raise exception 'este arquivo só roda pelo scripts/homologacao.sh'; end if;
  -- integrações: desligadas, e as chaves de quem consulta a produção não valem aqui
  if to_regclass('public.trib_config') is not null then update public.trib_config set ativo = false; end if;
  if to_regclass('public.cib_config') is not null then update public.cib_config set ambiente = 'teste'; end if;
  if to_regclass('public.loc_integracao') is not null then update public.loc_integracao set ativa = false, chave_hash = null, chave_final = null; end if;
  -- pessoas, com tudo o que depende delas (vínculos, famílias, titulares, solicitações e anexos delas), e os registros de acesso
  foreach t in array array['int_chaves', 'cad_pessoas', 'cad_acessos_pessoais', 'cad_bic_historico', 'hab_familias', 'hab_membros', 'cem_sepultamentos', 'proc_solicitacoes', 'loc_consultas', 'rec_bic_envios', 'rec_offline_envios',
    'cid_solicitacoes', 'cid_pedidos', 'cid_perfis', 'rec_trajeto_pontos', 'seg_autocadastro_pedidos', 'seg_termos_aceites', 'acessos_log', 'aud_requisicoes', 'relatos_cidadao'] loop
    if to_regclass('public.' || t) is not null then execute format('truncate table public.%I cascade', t); end if;
  end loop;
  if to_regclass('public.mnt_chamados') is not null then update public.mnt_chamados set solicitante = null, contato = null; end if;
  -- campos do boletim marcados como dado sensível
  if to_regclass('public.cad_bic') is not null then
    update public.cad_bic b set valores = b.valores - array(select c.chave from public.cad_bic_campos c where c.cod_ibge = b.cod_ibge and c.entidade = b.entidade and c.sensivel) where exists (select 1 from public.cad_bic_campos c where c.cod_ibge = b.cod_ibge and c.entidade = b.entidade and c.sensivel);
  end if;
end $$;
