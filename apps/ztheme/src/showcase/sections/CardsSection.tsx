import {
  MetricCard,
  MetricCardDelta,
  MetricCardLabel,
  MetricCardValue,
  SignatureCard,
} from '@quiver/core-ui/components/ui/metric-card'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  CardAction,
} from '@quiver/core-ui/components/ui/card'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Separator } from '@quiver/core-ui/components/ui/separator'
import { Avatar, AvatarFallback, AvatarImage } from '@quiver/core-ui/components/ui/avatar'
import { TrendingUpIcon, StarIcon, ArrowRightIcon } from 'lucide-react'
import { DemoGrid } from './ButtonsSection'

export function CardsSection() {
  return (
    <div className="flex flex-col gap-6">
      <DemoGrid label="Signature metric cards">
        <MetricCard variant="gold">
          <MetricCardLabel>Network Revenue</MetricCardLabel>
          <MetricCardValue>$8.6M</MetricCardValue>
          <MetricCardDelta tone="up">↑ 12% YoY</MetricCardDelta>
        </MetricCard>

        <MetricCard variant="nightfall">
          <MetricCardLabel>Active Clinics</MetricCardLabel>
          <MetricCardValue>42</MetricCardValue>
          <MetricCardDelta tone="up">↑ +5 this quarter</MetricCardDelta>
        </MetricCard>

        <MetricCard variant="forest">
          <MetricCardLabel>Outcomes On Target</MetricCardLabel>
          <MetricCardValue>82%</MetricCardValue>
          <MetricCardDelta tone="up">↑ on target</MetricCardDelta>
        </MetricCard>

        <MetricCard variant="danger">
          <MetricCardLabel>Needs Review</MetricCardLabel>
          <MetricCardValue>4</MetricCardValue>
          <MetricCardDelta tone="warn">⚠ flagged</MetricCardDelta>
        </MetricCard>
      </DemoGrid>

      <DemoGrid label="Signature card shell (freeform content)">
        <SignatureCard variant="nightfall" contentClassName="px-3.5 pb-3.5">
          <div className="text-muted-foreground text-[0.625rem] font-medium uppercase tracking-[0.05em]">
            Custom layout
          </div>
          <div className="mt-2 flex items-start gap-4">
            <div>
              <div className="text-2xl font-semibold tabular-nums">12.4k</div>
              <div className="text-muted-foreground text-xs">Horizon</div>
            </div>
            <div className="border-border text-muted-foreground border-l pl-4 text-xs">
              Shell only — bring your own structure.
            </div>
          </div>
        </SignatureCard>
      </DemoGrid>

      <DemoGrid label="Basic variants">
        {/* Plain */}
        <Card>
          <CardHeader>
            <CardTitle>Plain Card</CardTitle>
            <CardDescription>A minimal card with header and content.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-sm">
              Content goes here. Can be any React node.
            </p>
          </CardContent>
        </Card>

        {/* With Footer */}
        <Card>
          <CardHeader>
            <CardTitle>With Footer</CardTitle>
            <CardDescription>Card with actions in the footer.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-sm">Ready to take the next step?</p>
          </CardContent>
          <CardFooter className="gap-2">
            <Button size="sm">Continue</Button>
            <Button size="sm" variant="outline">
              Cancel
            </Button>
          </CardFooter>
        </Card>

        {/* Stat Card */}
        <Card>
          <CardHeader>
            <CardDescription>Monthly Revenue</CardDescription>
            <CardTitle className="text-3xl font-bold tabular-nums">$12,450</CardTitle>
            <CardAction>
              <Badge variant="outline">
                <TrendingUpIcon />
                +8.2%
              </Badge>
            </CardAction>
          </CardHeader>
          <CardFooter className="flex-col items-start gap-1 text-sm">
            <div className="flex gap-2 font-medium">
              Trending up this month <TrendingUpIcon className="size-4" />
            </div>
            <div className="text-muted-foreground">Compared to last month</div>
          </CardFooter>
        </Card>

        {/* User Card */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <Avatar className="size-10">
                <AvatarImage src="" alt="User" />
                <AvatarFallback>JD</AvatarFallback>
              </Avatar>
              <div>
                <CardTitle className="text-base">Jane Doe</CardTitle>
                <CardDescription>Senior Engineer</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-sm">
              Leading platform architecture and developer experience initiatives.
            </p>
          </CardContent>
          <CardFooter>
            <Button variant="outline" size="sm">
              View Profile
            </Button>
          </CardFooter>
        </Card>

        {/* Interactive */}
        <Card className="cursor-pointer transition-shadow hover:shadow-md">
          <CardHeader>
            <CardTitle>Interactive Card</CardTitle>
            <CardDescription>Hover to see the shadow effect.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-sm">Click to navigate or perform an action.</p>
          </CardContent>
          <CardFooter>
            <Button variant="ghost" size="sm" className="ml-auto">
              Open <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </CardFooter>
        </Card>

        {/* With rating */}
        <Card>
          <CardHeader>
            <CardTitle>Product Rating</CardTitle>
            <CardAction>
              <div className="text-gold flex items-center gap-1">
                <StarIcon className="size-4 fill-current" />
                <span className="text-sm font-medium">4.8</span>
              </div>
            </CardAction>
          </CardHeader>
          <Separator />
          <CardContent className="pt-4">
            <ul className="flex flex-col gap-1.5 text-sm">
              <li className="flex items-center justify-between">
                <span className="text-muted-foreground">Design</span>
                <span>5.0</span>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-muted-foreground">Performance</span>
                <span>4.7</span>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-muted-foreground">Support</span>
                <span>4.6</span>
              </li>
            </ul>
          </CardContent>
        </Card>
      </DemoGrid>
    </div>
  )
}
