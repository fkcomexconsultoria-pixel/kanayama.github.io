# Publicar o site Kanayama no Cloudflare

O deploy usa três componentes:

- **Cloudflare Pages** publica as páginas e executa `GET /api/cambio`.
- **Workers KV** guarda a última PTAX de fechamento publicada.
- **Cloudflare Worker com Cron Triggers** consulta as séries diárias oficiais do SGS/PTAX do Banco Central após o fechamento, salva o resultado no KV e tenta novamente mais tarde se o boletim ainda não estiver disponível.

O sistema aceita a PTAX de fechamento do próprio dia assim que o Banco Central a publica. Em fins de semana, feriados ou indisponibilidade da fonte, mostra a última cotação disponível, com a data real do boletim. Os horários do Cron são tentativas; o Cloudflare não garante execução no minuto exato.

## Publicar

Os arquivos em `public/` já estão prontos para publicação; não há etapa de build. Antes de publicar, rode os testes da regra de datas:

```powershell
node --test functions/_shared/ptax.test.mjs functions/api/cambio.test.mjs scripts/update-ptax.test.mjs
```

Para publicar manualmente, autentique o Wrangler e envie **Pages e Worker**:

```powershell
npx.cmd wrangler login
npx.cmd wrangler pages deploy public --project-name kanayamasa --branch main
npx.cmd wrangler deploy --config wrangler-ptax-updater.toml
```

O arquivo `wrangler.toml` configura Pages e a vinculação KV da API. O Worker usa `wrangler-ptax-updater.toml`; a automação GitHub Actions também referencia o namespace em `.github/workflows/update-ptax.yml`. Os três IDs precisam corresponder. O ID atualmente configurado é `9ea53e1f90b74a27b775e888810e17c0`.

O projeto Pages existente é `kanayamasa`, com `https://www.kanayama.com.br` associado. O endereço alternativo do Pages é `https://kanayamasa.pages.dev`. Não publique o ZIP de demonstração nem use o GitHub Pages: hospedagem estática não executa a API nem o Worker.

## Deploy automático pelo GitHub

O workflow `.github/workflows/deploy-pages.yml` roda os testes e publica Pages e Worker a cada push na branch `main`. No repositório GitHub, configure os segredos `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`. O token precisa de permissão de edição para Cloudflare Pages, Workers Scripts e Workers KV Storage.

## Agendamento e atualização

O workflow `.github/workflows/update-ptax.yml` executa em um runner do GitHub, fora da rede do Cloudflare, nos dias úteis às **13h30, 14h30 e 15h30 no horário de Brasília** (16h30, 17h30 e 18h30 UTC). Ele consulta as séries SGS oficiais de compra e venda e grava no KV a última data comum às cinco moedas, sem substituir um snapshot por uma data mais antiga. As séries são consultadas sequencialmente, com timeout; o workflow também pode ser acionado manualmente.

O Banco Central retorna HTTP 403 às chamadas originadas nos Workers/Pages do Cloudflare, então os crons do Worker foram removidos; a atualização programada é responsabilidade do workflow GitHub. Ele precisa estar na branch padrão de um repositório conectado e requer os secrets `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`. O token precisa de permissão de edição para **Workers KV Storage** na conta que contém o namespace `9ea53e1f90b74a27b775e888810e17c0`. Sem conectar e habilitar esse workflow, a atualização diária ainda não estará ativa.

O endpoint `/api/cambio` serve o último snapshot válido no KV e, se estiver desatualizado, tenta consultar diretamente o Banco Central como fallback; como esse acesso pode ser bloqueado pelo Cloudflare, a atualização diária depende do workflow do GitHub estar conectado e autorizado. Em fins de semana, feriados ou indisponibilidade da fonte, a API preserva a última cotação válida e informa a data real do boletim.

## Verificar a publicação

- Abra `https://www.kanayama.com.br/cotacoes/` e confira a página.
- Abra `https://www.kanayama.com.br/api/cambio`; a resposta deve conter `source`, `retrieved_at` e cinco moedas.
- Confira a data e o tipo de boletim exibidos para cada moeda.
- No painel do Worker, consulte **Observability > Logs** após os horários agendados para confirmar salvamento ou ver se o Banco Central ainda não publicou o fechamento.

`public/_routes.json` limita a execução de Pages Functions a `/api/cambio`; páginas e recursos estáticos continuam sendo servidos diretamente.

## Ícone e prévia ao compartilhar

As páginas já incluem o favicon com o “Y” vermelho e os metadados Open Graph/Twitter para exibir o logo ao compartilhar o link. A imagem pública usada na prévia é `https://www.kanayama.com.br/static/images/kanayama-social-preview.png`.

Se o projeto Pages tiver outro nome ou passar a usar um domínio próprio, atualize as URLs `og:url`, `og:image` e `twitter:image` nas páginas em `public/` para o domínio público definitivo. A imagem e as páginas precisam estar públicas para que WhatsApp e outras plataformas consigam lê-las; a prévia pode demorar para atualizar por causa do cache da plataforma.

## Domínio próprio

O domínio `www.kanayama.com.br` já está conectado ao projeto Pages `kanayamasa`. O domínio raiz `kanayama.com.br` não aparece associado ao projeto; não altere seus registros DNS sem confirmar o destino atual.

## Créditos dos vídeos

- [Estormiz — navio Angela deixando o Porto de Oulu](https://commons.wikimedia.org/wiki/File:Angela_Oulu_20210724.webm), CC0.
- [USDA / Lance Cheung — navios no Wando Welch Terminal](https://commons.wikimedia.org/wiki/File:20201119-TFAA-LSC-0045-CLIP.webm), domínio público.
- [Work With Sounds — reach stacker no Porto de Rauma](https://commons.wikimedia.org/wiki/File:Container_reach_stacker,_Port_of_Rauma.webm), CC BY 3.0.
- [PaSt Photo — atracação do MSC Paris em Gdynia](https://commons.wikimedia.org/wiki/File:MSC_Paris_-_berthing_at_BCT_Gdynia,_Timelapse..webm), CC BY 3.0.
- [NASA — transporte marítimo do telescópio James Webb](https://commons.wikimedia.org/wiki/File:The_Webb_Telescope_Journey_to_Space_Part_2-_Loading_and_Departing.webm), domínio público.
- [Minamorcose — passagem marítima entre Port Fouad e Port Said](https://commons.wikimedia.org/wiki/File:The_water_passage_between_Port_Fouad_and_port_said.webm), CC0.
