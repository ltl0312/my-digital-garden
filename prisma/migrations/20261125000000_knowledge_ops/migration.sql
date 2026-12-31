-- 知识运营三件套：标签同义词、笔记向量、内容变更审计 + Note.reviewedAt
--
-- 全部使用 IF NOT EXISTS：本迁移可能在已经手工建过表的库上重放（例如先把
-- server/utils 里的读写代码上线的环境），重放必须是幂等的，否则 deploy 会中途失败。

-- 1) 标签同义词（alias 为主键，重复写入即覆盖）
CREATE TABLE IF NOT EXISTS "TagAlias" (
    "alias"     TEXT NOT NULL,
    "canonical" TEXT NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TagAlias_pkey" PRIMARY KEY ("alias")
);

CREATE INDEX IF NOT EXISTS "TagAlias_canonical_idx" ON "TagAlias"("canonical");

-- 2) 笔记向量（number[] 存 jsonb，已归一化，余弦=点积）
CREATE TABLE IF NOT EXISTS "NoteEmbedding" (
    "noteId"    TEXT NOT NULL,
    "slug"      TEXT NOT NULL,
    "model"     TEXT NOT NULL DEFAULT 'local-hash-512',
    "dim"       INTEGER NOT NULL DEFAULT 512,
    "vec"       JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NoteEmbedding_pkey" PRIMARY KEY ("noteId")
);

CREATE INDEX IF NOT EXISTS "NoteEmbedding_model_idx" ON "NoteEmbedding"("model");
CREATE INDEX IF NOT EXISTS "NoteEmbedding_slug_idx" ON "NoteEmbedding"("slug");

-- 3) 内容变更审计（只追加）
CREATE TABLE IF NOT EXISTS "EditAudit" (
    "id"        TEXT NOT NULL,
    "slug"      TEXT NOT NULL,
    "action"    TEXT NOT NULL,
    "actor"     TEXT,
    "detail"    JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EditAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "EditAudit_slug_idx" ON "EditAudit"("slug");
CREATE INDEX IF NOT EXISTS "EditAudit_createdAt_idx" ON "EditAudit"("createdAt");
CREATE INDEX IF NOT EXISTS "EditAudit_action_idx" ON "EditAudit"("action");

-- 4) Note.reviewedAt —— 陈旧度筛选要能走索引
ALTER TABLE "Note" ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Note_reviewedAt_idx" ON "Note"("reviewedAt");
