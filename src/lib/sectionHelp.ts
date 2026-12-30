export interface SectionHelpEntry {
  title: string;
  purpose: string;
  features: string[];
  tip?: string;
}

export const sectionHelp: Record<string, SectionHelpEntry> = {
  dashboard: {
    title: "Dashboard",
    purpose: "Visão geral rápida da sua cervejaria, reunindo os principais indicadores e atalhos para as tarefas mais comuns.",
    features: [
      "Resumo de receitas, lotes, inventário e custo médio por litro.",
      "Acesso rápido para criar receita, lote ou timer.",
      "Gráficos de produção e consumo recente.",
    ],
    tip: "Use os cards de atalho para criar uma receita ou iniciar um lote em poucos cliques.",
  },
  recipes: {
    title: "Receitas",
    purpose: "Gerencie todas as suas receitas de cerveja: crie, edite, duplique, exclua e visualize os cálculos de cada uma.",
    features: [
      "Cadastro completo de receitas com fermentáveis, lúpulos, leveduras e aditivos.",
      "Cálculo automático de OG, FG, IBU, SRM/EBC e ABV.",
      "Duplicar, editar ou excluir receitas existentes.",
    ],
    tip: "Clique em uma receita para editar seus detalhes ou use o botão de duplicar para criar variantes rapidamente.",
  },
  ai: {
    title: "Assistente IA",
    purpose: "Assistente inteligente integrado ao BrewCraft que ajuda a criar receitas, responder dúvidas cervejeiras e sugerir ajustes com base nos seus dados.",
    features: [
      "Geração de receitas por estilo ou objetivo.",
      "Resposta a dúvidas sobre processos e ingredientes.",
      "Análise e sugestões de melhoria para receitas existentes.",
    ],
    tip: "Seja específico em suas perguntas para obter sugestões mais precisas de ingredientes e quantidades.",
  },
  batches: {
    title: "Lotes",
    purpose: "Acompanhe todo o histórico de produção, desde o planejamento até a finalização de cada lote brassado.",
    features: [
      "Criação de lotes a partir de receitas cadastradas.",
      "Registro de medições (OG, FG, pH, temperatura) e notas de produção.",
      "Controle de status (em andamento, finalizado, cancelado).",
    ],
    tip: "Vincule um lote a uma receita para manter o histórico completo de comparação entre planejado e produzido.",
  },
  settings: {
    title: "Configurações",
    purpose: "Ajustes gerais do aplicativo, incluindo unidades de medida, idioma, preferências de exibição e integrações.",
    features: [
      "Configuração de idioma e unidade de medida (métrica/imperial).",
      "Preferências de tema e notificações.",
      "Gerenciamento de dados e exportação/importação.",
    ],
    tip: "Altere a unidade de medida para adaptar os cálculos ao seu padrão de trabalho.",
  },
  "recipe-form": {
    title: "Nova Receita / Editar Receita",
    purpose: "Formulário completo para criar uma receita do zero ou editar uma existente, com todos os campos de ingredientes e equipamentos.",
    features: [
      "Cadastro de fermentáveis, lúpulos, leveduras e outros ingredientes.",
      "Configuração de equipamento, eficiência e volumes.",
      "Cálculo automático de estatísticas da receita.",
    ],
    tip: "Preencha os dados do equipamento primeiro para que os cálculos de volume e eficiência fiquem corretos.",
  },
  "batch-detail": {
    title: "Detalhes do Lote",
    purpose: "Acompanhamento detalhado de um lote específico, com registro de medições, etapas e custos de produção.",
    features: [
      "Registro de medições ao longo da fermentação.",
      "Acompanhamento de custos e rendimento do lote.",
      "Notas de degustação e observações finais.",
    ],
    tip: "Atualize as medições regularmente para ter um histórico preciso da evolução do lote.",
  },
  devices: {
    title: "Dispositivos",
    purpose: "Gerencie dispositivos IoT conectados ao BrewCraft para monitoramento remoto de temperatura e outros parâmetros.",
    features: [
      "Cadastro e conexão de dispositivos inteligentes.",
      "Leitura de sensores em tempo real.",
      "Alertas e automações baseadas nos dados dos dispositivos.",
    ],
    tip: "Mantenha os dispositivos conectados para receber notificações automáticas de mudança de temperatura.",
  },
  webhooks: {
    title: "Webhooks",
    purpose: "Integre o BrewCraft com serviços externos enviando dados de eventos (receitas, lotes, inventário) via webhook.",
    features: [
      "Cadastro de URLs de destino para eventos.",
      "Seleção de quais eventos disparar notificações.",
      "Teste e histórico de entregas de webhook.",
    ],
    tip: "Use o webhook para enviar dados de lotes finalizados para seu próprio sistema ou planilha.",
  },
  inventory: {
    title: "Inventário",
    purpose: "Controle de estoque de ingredientes e insumos, com rastreamento de quantidades, custos e reposição.",
    features: [
      "Cadastro de itens de estoque com quantidade e preço.",
      "Entrada e saída de materiais.",
      "Alertas de estoque baixo.",
    ],
    tip: "Registre cada compra e uso de insumo para manter o custo por litro sempre atualizado.",
  },
  calculators: {
    title: "Calculadoras",
    purpose: "Ferramentas de cálculo rápido para cervejeiros: ABV, diluição, carbonatação, conversão de unidades e mais.",
    features: [
      "Cálculo de teor alcoólico (ABV) a partir de OG e FG.",
      "Calculadora de diluição e ajustes de volume.",
      "Conversão de unidades de medida cervejeira.",
    ],
    tip: "Use a calculadora de ABV para verificar rapidamente o teor final da sua cerveja.",
  },
  brewday: {
    title: "Dia de Brassagem",
    purpose: "Planejamento e acompanhamento passo a passo do dia de produção, com temporizadores e registro de medições em tempo real.",
    features: [
      "Cronograma das etapas de mostura, fervura e resfriamento.",
      "Temporizadores integrados para cada etapa.",
      "Registro de temperatura, volume e gravidade durante o processo.",
    ],
    tip: "Siga o cronograma e registre as medições em tempo real para garantir consistência entre lotes.",
  },
  profiles: {
    title: "Perfis",
    purpose: "Perfis de água, levedura e equipamento salvos para reutilizar em receitas e cálculos.",
    features: [
      "Cadastro de perfis de água com composição mineral.",
      "Perfis de levedura com características de fermentação.",
      "Configuração de equipamento padrão.",
    ],
    tip: "Crie perfis de água para diferentes estilos e reaplique-os nas receitas com um clique.",
  },
  water: {
    title: "Química da Água & Mostura",
    purpose: "Ajuste mineral avançado da água de cervejamento, com separação de mostura/lavagem, otimizador de sais e estimativa de pH da mostura.",
    features: [
      "Seleção de perfil de água de origem e alvo.",
      "Cálculo de adições de sais por volume.",
      "Otimizador automático de sais para atingir o perfil desejado.",
      "Estimativa de pH da mostura com base nos grãos e ácidos.",
    ],
    tip: "Use o otimizador de sais para atingir automaticamente o perfil mineral alvo do estilo escolhido.",
  },
  styles: {
    title: "Estilos",
    purpose: "Guia de estilos de cerveja (BJCP 2021 + personalizados) com parâmetros de referência para comparação com suas receitas.",
    features: [
      "Listagem de estilos BJCP 2021 com faixas de OG, FG, IBU, SRM e ABV.",
      "Estilos personalizados criados pelo usuário.",
      "Busca e filtragem de estilos.",
    ],
    tip: "Use os parâmetros de estilo como referência ao criar ou ajustar uma receita.",
  },
  "style-detail": {
    title: "Detalhes do Estilo",
    purpose: "Informações detalhadas de um estilo específico, incluindo categoria, tipo, aroma, aparência, sabor e exemplos.",
    features: [
      "Perfil completo do estilo selecionado.",
      "Faixas de parâmetros (OG, FG, IBU, SRM, ABV, EBC).",
      "Descrições sensoriais e históricas.",
    ],
    tip: "Consulte os exemplos do estilo para encontrar referências comerciais similares à sua receita.",
  },
  reports: {
    title: "Relatórios",
    purpose: "Relatórios de produção, custos e consumo de ingredientes com gráficos e resumos financeiros.",
    features: [
      "Resumo de lotes, litros produzidos e custo total.",
      "Gráficos de produção e custo por mês.",
      "Ranking de lúpulos e fermentáveis mais usados.",
      "Custo detalhado por receita.",
    ],
    tip: "Acompanhe o custo por litro para precificar melhor suas cervejas.",
  },
  "cloud-sync": {
    title: "Nuvem e Sincronização",
    purpose: "Sincronização automática de dados entre dispositivos via Dropbox ou Google Drive, com criptografia de chaves de API.",
    features: [
      "Conexão com Dropbox ou Google Drive.",
      "Sincronização automática após inatividade.",
      "Senha de sincronização para criptografia de dados sensíveis.",
      "Backup manual e restauração.",
    ],
    tip: "Configure uma senha de sincronização para proteger suas chaves de API (como Gemini) na nuvem.",
  },
  timers: {
    title: "Temporizadores",
    purpose: "Gerenciamento global de temporizadores para acompanhar etapas de mostura, fervura, dry hop e outros processos.",
    features: [
      "Criação de temporizadores com duração personalizada.",
      "Associação a lotes, receitas ou dispositivos.",
      "Controle de iniciar, pausar, cancelar e concluir.",
      "Notificações ao concluir temporizadores.",
    ],
    tip: "Associe um temporizador a um lote para acompanhar o tempo de cada etapa da produção.",
  },
  "fermentation-simulator": {
    title: "Simulador de Fermentação",
    purpose: "Simulação detalhada da fermentação com diferentes cepas de levedura, perfis de temperatura e cenários comparativos.",
    features: [
      "Simulação de curva de gravidade específica ao longo do tempo.",
      "Banco de 23 cepas de levedura com perfis detalhados.",
      "Comparação entre múltiplos cenários de fermentação.",
      "Exportação e importação de simulações em JSON.",
    ],
    tip: "Crie cenários diferentes para comparar como leveduras ou temperaturas afetam o resultado final.",
  },
  "water-profile": {
    title: "Perfil de Água Avançado",
    purpose: "Calculadora completa de ajuste mineral com perfis de cidade, metas por estilo BJCP, parser de relatórios EPA e relatórios salvos.",
    features: [
      "Perfis de água de cidades do Brasil e do mundo.",
      "Metas de água por estilo BJCP.",
      "Parser de relatórios de água (EPA).",
      "Exportação e importação de relatórios em JSON.",
    ],
    tip: "Use o parser EPA para importar automaticamente a composição da sua água da torneira.",
  },
  organizations: {
    title: "Organizações",
    purpose: "Gerenciamento de organizações colaborativas para compartilhar receitas, lotes e inventário com outros cervejeiros.",
    features: [
      "Criação e gerenciamento de organizações.",
      "Convite de membros com diferentes papéis (owner, admin, member, viewer).",
      "Compartilhamento de receitas e lotes dentro da organização.",
    ],
    tip: "Convide outros cervejeiros para colaborar em receitas e lotes dentro da mesma organização.",
  },
  sharing: {
    title: "Compartilhamento",
    purpose: "Compartilhe receitas e lotes com outras pessoas através de links seguros, com opções de expiração, senha e comentários.",
    features: [
      "Criação de links de compartilhamento para receitas e lotes.",
      "Proteção com senha e data de expiração configurável.",
      "Permissão para comentários nos links compartilhados.",
      "Acesso público para visualização sem login.",
    ],
    tip: "Defina uma data de expiração para links temporários e proteja com senha quando necessário.",
  },
  diagnostics: {
    title: "Diagnostics",
    purpose: "Execução de diagnóstico completo do aplicativo, teste de módulos individuais e geração de relatórios técnicos.",
    features: [
      "Execução de testes de diagnóstico por módulo.",
      "Histórico de execuções com resumo de aprovados/falhas.",
      "Exportação de relatórios em JSON, HTML e TXT.",
      "Notificações ao concluir o diagnóstico.",
    ],
    tip: "Execute o diagnóstico completo periodicamente para verificar a saúde do aplicativo.",
  },
};

