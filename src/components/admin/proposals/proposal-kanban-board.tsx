"use client"

import { useState } from "react"
import {
  DndContext,
  DragOverlay,
  useSensor,
  useSensors,
  PointerSensor,
  TouchSensor,
  type DragStartEvent,
  type DragEndEvent,
  useDraggable,
  useDroppable,
} from "@dnd-kit/core"
import { cn } from "@/lib/utils"
import { rupiah } from "@/lib/proposal-document"
import { PROPOSAL_STAGES, type ProposalStage } from "@/lib/proposal-stages"
import type { Proposal } from "./types"

interface ProposalKanbanBoardProps {
  proposals: Proposal[]
  onOpenDetail: (proposal: Proposal) => void
  onStageChange: (id: string, stage: ProposalStage) => void
}

export function ProposalKanbanBoard({ proposals, onOpenDetail, onStageChange }: ProposalKanbanBoardProps) {
  const [activeCard, setActiveCard] = useState<Proposal | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
  )

  const handleDragStart = (event: DragStartEvent) =>
    setActiveCard(proposals.find((p) => p.id === event.active.id) ?? null)

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveCard(null)
    const current = proposals.find((p) => p.id === active.id)
    const target = PROPOSAL_STAGES.find((stage) => stage.key === over?.id)
    if (current && target && current.stage !== target.key) onStageChange(current.id, target.key)
  }

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-4">
        {PROPOSAL_STAGES.map((stage) => (
          <ProposalColumn
            key={stage.key}
            stageKey={stage.key}
            label={stage.label}
            items={proposals.filter((p) => p.stage === stage.key)}
            onOpenDetail={onOpenDetail}
          />
        ))}
      </div>
      <DragOverlay>
        {activeCard && (
          <div className="w-[256px] cursor-grabbing rounded-md border bg-card p-3 text-left shadow-lg">
            <ProposalCard proposal={activeCard} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

function ProposalColumn({
  stageKey,
  label,
  items,
  onOpenDetail,
}: {
  stageKey: string
  label: string
  items: Proposal[]
  onOpenDetail: (proposal: Proposal) => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stageKey })
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn("flex w-[272px] shrink-0 flex-col rounded-lg border bg-muted/30", isOver && "border-primary")}
    >
      <h2 className="flex items-center justify-between border-b px-3 py-2.5 text-sm font-medium">
        {label}
        <span className="text-muted-foreground tabular-nums">{items.length}</span>
      </h2>
      <div className="min-h-40 max-h-[calc(100vh-340px)] flex-1 space-y-2 overflow-y-auto p-2">
        {items.length === 0 && <p className="px-1 py-2 text-sm text-muted-foreground">Belum ada penawaran.</p>}
        {items.map((proposal) => (
          <ProposalCardDraggable key={proposal.id} proposal={proposal} onOpenDetail={onOpenDetail} />
        ))}
      </div>
    </section>
  )
}

function ProposalCardDraggable({
  proposal,
  onOpenDetail,
}: {
  proposal: Proposal
  onOpenDetail: (proposal: Proposal) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: proposal.id })
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={() => !isDragging && onOpenDetail(proposal)}
      className={cn(
        "block w-full cursor-grab rounded-md border bg-card p-3 text-left hover:border-foreground/30",
        isDragging && "opacity-30",
      )}
    >
      <ProposalCard proposal={proposal} />
    </button>
  )
}

function ProposalCard({ proposal }: { proposal: Proposal }) {
  const owner = proposal.assignedTo?.name || proposal.assignedTo?.email
  return (
    <span className="block space-y-1 text-sm">
      <span className="line-clamp-2 block font-medium">{proposal.institutionName}</span>
      {proposal.institutionType && <span className="block text-muted-foreground">{proposal.institutionType}</span>}
      {proposal.estimatedValueIdr != null && (
        <span className="block tabular-nums">{rupiah(proposal.estimatedValueIdr)}</span>
      )}
      <span className="block text-xs text-muted-foreground">
        {proposal.letterNumber
          ? `${proposal.letterNumber}${proposal.issuedAt ? "" : " (sedang direvisi)"}`
          : "Surat belum diterbitkan"}
      </span>
      {owner && <span className="block truncate text-xs text-muted-foreground">{owner}</span>}
    </span>
  )
}
