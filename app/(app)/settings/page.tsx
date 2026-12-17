import { createClient } from '@/lib/supabase/server'
import { ensureBusiness } from '@/lib/business'
import { updateBusinessSettings } from '@/actions/bookkeeping'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const supabase = await createClient()
  const { business } = await ensureBusiness()

  const { count: productsCount } = await supabase.from('products').select('id', { count: 'exact', head: true })
  const { count: customersCount } = await supabase.from('customers').select('id', { count: 'exact', head: true })

  return (
    <>
      <h1>Paramètres de la boutique</h1>

      <div className="card">
        <p className="muted small" style={{ marginTop: 0 }}>
          Ces informations apparaissent sur vos messages de confirmation WhatsApp et vos rappels de crédit client
          (numéros MTN MoMo et Orange Money).
        </p>
        <form action={updateBusinessSettings}>
          <div className="grid2">
            <div>
              <label htmlFor="b-name">Nom de la boutique</label>
              <input
                id="b-name"
                name="name"
                required
                defaultValue={business?.name ?? 'Ma Boutique'}
                placeholder="Mami Ngono Boutique"
              />
            </div>
            <div>
              <label htmlFor="b-country">Pays (devise FCFA)</label>
              <select id="b-country" name="country" defaultValue={business?.country ?? 'CM'}>
                <option value="CM">Cameroun (XAF)</option>
                <option value="CI">Côte d&apos;Ivoire (XOF)</option>
                <option value="SN">Sénégal (XOF)</option>
                <option value="GA">Gabon (XAF)</option>
                <option value="CG">Congo (XAF)</option>
                <option value="BJ">Bénin (XOF)</option>
                <option value="TG">Togo (XOF)</option>
              </select>
            </div>
          </div>

          <div className="grid3">
            <div>
              <label htmlFor="b-wa">Numéro WhatsApp boutique</label>
              <input
                id="b-wa"
                name="whatsapp_number"
                defaultValue={business?.whatsapp_number ?? ''}
                placeholder="+237 670 00 00 01"
              />
            </div>
            <div>
              <label htmlFor="b-mtn">Numéro MTN MoMo</label>
              <input
                id="b-mtn"
                name="momo_mtn_number"
                defaultValue={business?.momo_mtn_number ?? ''}
                placeholder="+237 670 00 00 01"
              />
            </div>
            <div>
              <label htmlFor="b-om">Numéro Orange Money</label>
              <input
                id="b-om"
                name="momo_orange_number"
                defaultValue={business?.momo_orange_number ?? ''}
                placeholder="+237 690 00 00 02"
              />
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <button className="btn" type="submit">
              Enregistrer les paramètres
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <h2>Résumé du compte</h2>
        <div className="row">
          <span className="muted">Devise</span>
          <strong>{business?.currency ?? 'XAF'} (FCFA)</strong>
        </div>
        <div className="row">
          <span className="muted">Produits actifs au catalogue</span>
          <strong>{productsCount ?? 0}</strong>
        </div>
        <div className="row">
          <span className="muted">Clients enregistrés</span>
          <strong>{customersCount ?? 0}</strong>
        </div>
      </div>
    </>
  )
}
