export interface StockMovement {
    period: string
    inbound: number
    outbound: number
    net: number
    [key: string]: string | number
  }

export interface ChartDataPoint { [key: string]: unknown }

export interface ProductMovement {
    product: string
    inbound: number
    outbound: number
    net: number
    [key: string]: string | number
  }
