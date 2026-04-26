import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { generateSlug } from "@quiver/types";
import { Org } from "./Org";

@Entity("org_relationship")
@Index("UQ_org_rel_source_target_context", ["sourceOrgId", "targetOrgId", "context"], {
  unique: true,
})
@Index("IX_org_rel_source_deactivated", ["sourceOrgId", "deactivatedAt"])
@Index("IX_org_rel_target_deactivated", ["targetOrgId", "deactivatedAt"])
@Index("IX_org_rel_context", ["context"])
export class OrgRelationship {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "varchar", length: 24, unique: true })
  slug!: string;

  @Column({ type: "int", name: "source_org_id" })
  sourceOrgId!: number;

  @Column({ type: "int", name: "target_org_id" })
  targetOrgId!: number;

  @Column({ type: "tinyint", unsigned: true })
  context!: number;

  @Column({ type: "boolean", default: false, name: "is_hipaa_ba" })
  isHipaaBa!: boolean;

  @Column({ type: "datetime", precision: 3, nullable: true, name: "deactivated_at" })
  deactivatedAt!: Date | null;

  @Column({ type: "json", nullable: true })
  metadata!: Record<string, unknown> | null;

  @CreateDateColumn({ type: "datetime", precision: 3, name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "datetime", precision: 3, name: "updated_at" })
  updatedAt!: Date;

  @ManyToOne(
    () => Org,
    { onDelete: "RESTRICT" },
  )
  @JoinColumn({ name: "source_org_id" })
  sourceOrg!: Org;

  @ManyToOne(
    () => Org,
    { onDelete: "RESTRICT" },
  )
  @JoinColumn({ name: "target_org_id" })
  targetOrg!: Org;

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug();
    }
  }
}
