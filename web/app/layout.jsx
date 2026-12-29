import "./design.css";

export const metadata = {
  title: "DXB BOT SIGNALS",
  description: "Private single-owner trading workspace for market charts, MT5 connectivity and strategy research."
};
export default function RootLayout({ children }) {
  return <html lang="en"><body style={{margin:0,background:"#080d18",color:"#e5e7eb",fontFamily:"Arial,Helvetica,sans-serif"}}>
    {children}
    <style>{`
      *,*::before,*::after{box-sizing:border-box}
      html{width:100%;overflow-x:hidden;-webkit-text-size-adjust:100%}
      body{width:100%;min-width:320px;overflow-x:hidden}
      button,select,input,textarea{font:inherit}
      button{touch-action:manipulation}
      @media(max-width:640px){
        main{width:100%;padding:16px 12px 36px!important}
        main header h1{font-size:23px!important;line-height:1.2}
        main header{align-items:flex-start!important}
        main nav{width:100%;max-width:100%;-webkit-overflow-scrolling:touch;scrollbar-width:thin}
        main nav button{min-height:42px;padding:10px 12px!important}
        main section{min-width:0}
        main section[style*="padding"]{padding:14px!important}
        main input,main select,main textarea{font-size:16px!important;min-height:44px}
        main button{min-height:42px}
        main form[style*="grid-template-columns"]{grid-template-columns:minmax(0,1fr)!important}
        main div[style*="grid-template-columns"]{min-width:0}
        main svg{max-width:100%}
        main p{overflow-wrap:anywhere}
      }
      @media(max-width:380px){
        main{padding-left:9px!important;padding-right:9px!important}
        main header h1{font-size:21px!important}
      }
    `}</style>
  </body></html>;
}
